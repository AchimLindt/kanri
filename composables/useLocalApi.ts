/* SPDX-FileCopyrightText: Copyright (c) 2022-2026 trobonox <hello@trobo.dev>, AchimLindt

SPDX-License-Identifier: GPL-3.0-or-later

Kanri is an offline Kanban board app made using Tauri and Nuxt.
Copyright (C) 2022-2026 trobonox <hello@trobo.dev>

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
GNU General Public License for more details.

You should have received a copy of the GNU General Public License
along with this program.  If not, see <https://www.gnu.org/licenses/>.
*/

// Main-window side of the local API (spec docs/specs/local-api.md): answers the requests the Rust
// HTTP server forwards as "local-api:request" events. Every change goes through store actions,
// so the auto-save persists it and open board pages update right away.

import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import type { UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import type { Card, CardLink, Tag, Task } from "@/types/kanban-types";
import { normalizeLinkUrl } from "@/utils/cardLinks";
import { documentFileName, normalizeDocumentPath } from "@/utils/documentPaths";
import { generateUniqueID } from "@/utils/idGenerator";
import {
  ApiError,
  DEFAULT_LIST_LIMIT,
  LOCAL_API_REQUEST_EVENT,
  MAX_LIST_LIMIT,
  allCards,
  findActiveCard,
  findBoard,
  findCardBySource,
  findColumn,
  handleLocalApiRequest,
  isAbsolutePath,
  isAllowedCardColor,
  isMarkdownPath,
  optionalBoolean,
  optionalInteger,
  optionalString,
  optionalStringArray,
  parseApiDueDate,
  parseSource,
  requiredString,
  summarizeCard,
  type ApiArgs,
  type LocalApiRequest,
  type OperationExecutor,
} from "@/utils/localApi";
import { descriptionToHtml } from "@/utils/quickCapture";
import { stripHtml } from "@/utils/search";

type BoardsStore = ReturnType<typeof useBoardsStore>;
type SettingsStore = ReturnType<typeof useSettingsStore>;

const MAX_NAME_LENGTH = 500;

function parseLinks(value: unknown): Array<CardLink> {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new ApiError(400, `"links" must be an array`);
  return value.map((entry) => {
    const raw = typeof entry === "string" ? { url: entry } : (entry as { url?: unknown; title?: unknown });
    if (typeof raw?.url !== "string") throw new ApiError(400, `every link needs a "url" string`);
    const normalized = normalizeLinkUrl(raw.url);
    if (!normalized.ok) throw new ApiError(400, `invalid link (${normalized.error}): ${raw.url}`);
    const link: CardLink = { id: generateUniqueID(), url: normalized.url };
    if (typeof raw.title === "string" && raw.title.trim()) link.title = raw.title.trim();
    return link;
  });
}

function checkDocumentPath(path: string): void {
  if (!isAbsolutePath(path)) throw new ApiError(400, `document path must be absolute: ${path}`);
  if (!isMarkdownPath(path)) throw new ApiError(400, `document must be a Markdown file (.md, .markdown): ${path}`);
}

function cardHaystack(card: Card): string {
  return [
    card.name ?? "",
    card.description ? stripHtml(card.description) : "",
    ...(card.tasks ?? []).map((t) => t?.name ?? ""),
    ...(card.tags ?? []).map((t) => t?.text ?? ""),
    ...(card.links ?? []).map((l) => `${l?.title ?? ""} ${l?.url ?? ""}`),
    ...(card.documents ?? []).map((d) => (d?.path ? documentFileName(d.path) : "")),
  ]
    .join("\n")
    .toLowerCase();
}

/** The operations behind the REST routes and MCP tools. */
export function createLocalApiOperations(
  boards: BoardsStore,
  settings: SettingsStore,
  appVersion: () => string
): OperationExecutor {
  const operations: Record<string, (args: ApiArgs) => unknown> = {
    status: () => ({ app: "kanri", version: appVersion(), boards: boards.boards.length }),

    list_boards: (args) => {
      const includeCards = optionalBoolean(args, "includeCards") ?? false;
      const includeArchived = optionalBoolean(args, "includeArchived") ?? false;
      return boards.boards.map((board) => {
        const result: Record<string, unknown> = {
          id: board.id,
          title: board.title,
          tags: (board.globalTags ?? []).map((t) => t.text),
          archivedCardCount: (board.archivedCards ?? []).length,
          columns: (board.columns ?? []).map((column) => {
            const col: Record<string, unknown> = {
              id: column.id,
              title: column.title,
              isDoneColumn: !!column.isDoneColumn,
              isQuickCaptureInbox:
                settings.quickCaptureBoardId === board.id && settings.quickCaptureColumnId === column.id,
              cardCount: (column.cards ?? []).length,
            };
            if (includeCards) {
              col.cards = (column.cards ?? []).map((card) => summarizeCard(board, column.id, column.title, card));
            }
            return col;
          }),
        };
        if (includeCards && includeArchived) {
          result.archivedCards = (board.archivedCards ?? []).map((entry) =>
            summarizeCard(board, entry.columnId, entry.columnTitle, entry.card, { archived: true })
          );
        }
        return result;
      });
    },

    list_cards: (args) => {
      const boardRef = optionalString(args, "board");
      const columnRef = optionalString(args, "column");
      if (columnRef && !boardRef) throw new ApiError(400, `"column" requires "board"`);
      const terms = (optionalString(args, "query") ?? "").toLowerCase().split(/\s+/).filter((t) => t.length > 0);
      const includeArchived = optionalBoolean(args, "includeArchived") ?? false;
      const limit = Math.min(Math.max(optionalInteger(args, "limit") ?? DEFAULT_LIST_LIMIT, 1), MAX_LIST_LIMIT);

      const board = boardRef ? findBoard(boards.boards, boardRef) : undefined;
      const column = board && columnRef ? findColumn(board, columnRef) : undefined;
      const matches = allCards(board ? [board] : boards.boards, includeArchived).filter((entry) => {
        if (entry.card.name === "---") return false;
        if (column && (entry.archived || entry.columnId !== column.id)) return false;
        if (terms.length === 0) return true;
        const haystack = cardHaystack(entry.card);
        return terms.every((term) => haystack.includes(term));
      });
      return {
        total: matches.length,
        cards: matches
          .slice(0, limit)
          .map((e) => summarizeCard(e.board, e.columnId, e.columnTitle, e.card, { archived: e.archived })),
      };
    },

    get_card: (args) => {
      const cardId = requiredString(args, "card");
      const boardRef = optionalString(args, "board");
      const entry = allCards(boardRef ? [findBoard(boards.boards, boardRef)] : boards.boards, true).find(
        (e) => e.card.id === cardId
      );
      if (!entry) throw new ApiError(404, `card not found: ${cardId}`);
      return summarizeCard(entry.board, entry.columnId, entry.columnTitle, entry.card, {
        archived: entry.archived,
        fullDescription: true,
      });
    },

    create_card: (args) => {
      const board = findBoard(boards.boards, requiredString(args, "board"));
      const inboxColumnId = settings.quickCaptureBoardId === board.id ? settings.quickCaptureColumnId : undefined;
      const column = findColumn(board, optionalString(args, "column"), inboxColumnId);
      const name = requiredString(args, "name").slice(0, MAX_NAME_LENGTH);
      const description = optionalString(args, "description");
      const dueDate = parseApiDueDate(args.dueDate);
      const tagTexts = [...new Set(optionalStringArray(args, "tags"))];
      const taskNames = optionalStringArray(args, "tasks");
      const links = parseLinks(args.links);
      const documentPaths = optionalStringArray(args, "documents");
      documentPaths.forEach(checkDocumentPath);
      const color = optionalString(args, "color");
      if (color && !isAllowedCardColor(color)) throw new ApiError(400, `unsupported color: ${color}`);
      const source = parseSource(args.source);
      const addToTop = optionalBoolean(args, "addToTop") ?? true;
      const allowDuplicate = optionalBoolean(args, "allowDuplicate") ?? false;
      const dryRun = optionalBoolean(args, "dryRun") ?? false;

      if (source && !allowDuplicate) {
        const existing = findCardBySource(boards.boards, source);
        if (existing) throw new ApiError(409, "a card with this source already exists", existing);
      }

      const documents: Array<{ id: string; path: string }> = [];
      for (const path of documentPaths) {
        if (!documents.some((d) => normalizeDocumentPath(d.path) === normalizeDocumentPath(path))) {
          documents.push({ id: generateUniqueID(), path });
        }
      }

      if (dryRun) {
        return {
          dryRun: true,
          boardId: board.id,
          boardTitle: board.title,
          columnId: column.id,
          columnTitle: column.title,
          name,
          newTags: tagTexts.filter(
            (text) => !(board.globalTags ?? []).some((t) => t.text.toLowerCase() === text.toLowerCase())
          ),
        };
      }

      // tags: reuse the board's tag with the same text (case-insensitive), else create it
      const tags: Array<Tag> = tagTexts.map((text) => {
        const existing = (board.globalTags ?? []).find((t) => t.text.toLowerCase() === text.toLowerCase());
        if (existing) return { id: existing.id, text: existing.text, color: existing.color, style: existing.style };
        const tag: Tag = { id: generateUniqueID(), text };
        boards.addGlobalTag(board.id, { ...tag });
        return tag;
      });

      const tasks: Array<Task> = taskNames.map((taskName) => ({ id: generateUniqueID(), name: taskName, finished: false }));
      const card: Card = {
        id: generateUniqueID(),
        name,
        description: description ? descriptionToHtml(description) : "",
        color: color ?? "",
        tasks,
        dueDate: dueDate ?? null,
        isDueDateCounterRelative: false,
        isDueDateCompleted: false,
        tags,
        documents,
        links,
      };
      if (source) card.source = source;
      boards.createCard(board.id, column.id, card, addToTop);

      const created = findActiveCard(boards.boards, card.id as string, board.id);
      return summarizeCard(created.board, created.column.id, created.column.title, created.card, {
        fullDescription: true,
      });
    },

    add_task: (args) => {
      const { board, column, card } = findActiveCard(boards.boards, requiredString(args, "card"), optionalString(args, "board"));
      const name = requiredString(args, "name").slice(0, MAX_NAME_LENGTH);
      const existing = (card.tasks ?? []).find((t) => (t?.name ?? "").toLowerCase() === name.toLowerCase());
      if (existing) {
        throw new ApiError(409, "the card already has a task with this name", {
          id: existing.id,
          name: existing.name,
          finished: !!existing.finished,
        });
      }
      if (optionalBoolean(args, "dryRun")) return { dryRun: true, cardId: card.id, cardName: card.name, task: name };

      const task: Task = { id: generateUniqueID(), name, finished: false };
      boards.mutateCard(board.id, column.id, card.id as string, (c) => {
        if (!c.tasks) c.tasks = [];
        c.tasks.push(task);
      });
      return { task, card: summarizeCard(board, column.id, column.title, card) };
    },

    set_task_finished: (args) => {
      const { board, column, card } = findActiveCard(boards.boards, requiredString(args, "card"), optionalString(args, "board"));
      const taskRef = requiredString(args, "task");
      const finished = optionalBoolean(args, "finished") ?? true;
      const task =
        (card.tasks ?? []).find((t) => t?.id === taskRef) ??
        (card.tasks ?? []).find((t) => (t?.name ?? "").toLowerCase() === taskRef.toLowerCase());
      if (!task) throw new ApiError(404, `task not found on card "${card.name}": ${taskRef}`);
      if (optionalBoolean(args, "dryRun")) return { dryRun: true, cardId: card.id, task: task.name, finished };

      boards.mutateCard(board.id, column.id, card.id as string, () => {
        task.finished = finished;
      });
      return { task: { id: task.id, name: task.name, finished: !!task.finished }, cardId: card.id };
    },

    add_document: (args) => {
      const { board, column, card } = findActiveCard(boards.boards, requiredString(args, "card"), optionalString(args, "board"));
      const path = requiredString(args, "path");
      checkDocumentPath(path);
      const alreadyLinked = (card.documents ?? []).some(
        (d) => normalizeDocumentPath(d.path) === normalizeDocumentPath(path)
      );
      if (optionalBoolean(args, "dryRun")) return { dryRun: true, cardId: card.id, path, alreadyLinked };

      const id = boards.addCardDocument(board.id, column.id, card.id as string, path);
      return { documentId: id, path, alreadyLinked, cardId: card.id };
    },
  };

  return async (name, args) => {
    const operation = operations[name];
    if (!operation) throw new ApiError(404, `unknown operation: ${name}`);
    return operation(args ?? {});
  };
}

/* Host: request handling and server lifecycle in the main window */

interface LocalApiStartInfo {
  url: string;
  mcpUrl: string;
  port: number;
  discoveryFile: string;
}

/**
 * Call in the setup of layouts/default.vue; start() after boards.init() and loadSettings(),
 * stop() in onBeforeUnmount. Starts, restarts or stops the server when the settings change.
 */
export function useLocalApiHost() {
  const boards = useBoardsStore();
  const settings = useSettingsStore();

  let version = "";
  let unlisten: UnlistenFn | null = null;
  let started = false;
  let queue: Promise<unknown> = Promise.resolve();

  const execute = createLocalApiOperations(boards, settings, () => version);

  const answer = (id: number, status: number, body: unknown) =>
    invoke("local_api_respond", { id, status, body: body === null ? "" : JSON.stringify(body) }).catch((err) =>
      console.warn("Could not answer a local API request:", err)
    );

  const onRequest = async (request: LocalApiRequest) => {
    if (!boards.initialized) return answer(request.id, 503, { error: "Kanri is still loading" });
    try {
      const response = await handleLocalApiRequest(request, execute, version);
      return answer(request.id, response.status, response.body);
    } catch (err) {
      console.warn("Local API request failed:", err);
      return answer(request.id, 500, { error: "internal error" });
    }
  };

  // serialized, so quick setting changes cannot interleave start and stop
  const apply = () => {
    const run = async () => {
      if (!started || !settings.localApiEnabled) {
        try {
          await invoke("local_api_stop");
        } catch (err) {
          console.warn("Could not stop the local API:", err);
        }
        settings.setLocalApiStatus({ running: false, url: "", mcpUrl: "", discoveryFile: "", error: "" });
        return;
      }
      try {
        const info = await invoke<LocalApiStartInfo>("local_api_start", {
          port: settings.localApiPort,
          token: settings.localApiToken,
        });
        settings.setLocalApiStatus({
          running: true,
          url: info.url,
          mcpUrl: info.mcpUrl,
          discoveryFile: info.discoveryFile,
          error: "",
        });
      } catch (err) {
        console.warn("Could not start the local API:", err);
        settings.setLocalApiStatus({ running: false, url: "", mcpUrl: "", discoveryFile: "", error: String(err) });
      }
    };
    const result = queue.then(run, run);
    queue = result;
    return result;
  };

  watch(
    () => [settings.localApiEnabled, settings.localApiPort, settings.localApiToken],
    () => {
      if (started) void apply();
    }
  );

  const start = async () => {
    if (started) return;
    started = true;
    try {
      version = await getVersion();
    } catch {
      version = "";
    }
    try {
      unlisten = await getCurrentWebviewWindow().listen<LocalApiRequest>(LOCAL_API_REQUEST_EVENT, (event) => {
        void onRequest(event.payload);
      });
    } catch (err) {
      console.warn("Could not register the local API listener:", err);
      return;
    }
    await apply();
  };

  const stop = () => {
    started = false;
    unlisten?.();
    unlisten = null;
    void apply();
  };

  return { start, stop };
}
