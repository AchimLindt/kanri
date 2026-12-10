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

// Local API (spec docs/specs/local-api.md): pure helpers for the REST routes, the MCP endpoint
// and the card lookups. The operations themselves (store access) live in composables/useLocalApi.ts.

import type { Board, Card, CardSource, Column } from "@/types/kanban-types";
import { normalizeDocumentPath } from "@/utils/documentPaths";
import { parseDueDate } from "@/utils/reminders";
import { stripHtml } from "@/utils/search";

/* Constants and settings */

// event name shared with src-tauri/src/local_api.rs
export const LOCAL_API_REQUEST_EVENT = "local-api:request";
export const DEFAULT_LOCAL_API_PORT = 41785;
export const LOCAL_API_TOKEN_PATTERN = /^[0-9a-f]{64}$/;
export const DESCRIPTION_PREVIEW_LENGTH = 200;
export const DEFAULT_LIST_LIMIT = 200;
export const MAX_LIST_LIMIT = 1000;

// newest first; an unknown client version gets the newest one
export const MCP_PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

// columns that act as inbox when a card is created without a column
const INBOX_COLUMN = /inbox|backlog|to.?do|offen|neu|eingang/i;

// the swatches of the card dialog (components/modal/EditCard.vue)
export const CARD_COLOR_CLASSES = [
  "bg-pink-600",
  "bg-red-600",
  "bg-orange-600",
  "bg-yellow-600",
  "bg-green-600",
  "bg-teal-600",
  "bg-blue-600",
  "bg-purple-600",
  "bg-elevation-2",
];

export function normalizeLocalApiPort(value: unknown): number {
  const port = typeof value === "number" ? value : Number(value);
  return Number.isInteger(port) && port >= 1024 && port <= 65535 ? port : DEFAULT_LOCAL_API_PORT;
}

export function isValidLocalApiToken(value: unknown): value is string {
  return typeof value === "string" && LOCAL_API_TOKEN_PATTERN.test(value);
}

/** 256 random bits as 64 hex characters. */
export function generateLocalApiToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/* Requests and errors */

export interface LocalApiRequest {
  id: number;
  method: string;
  path: string;
  query: string;
  body: string;
}

/** body null = empty response (MCP notifications) */
export interface LocalApiResponse {
  status: number;
  body: unknown;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: unknown
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export type ApiArgs = Record<string, unknown>;

export function optionalString(args: ApiArgs, key: string): string | undefined {
  const value = args[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") throw new ApiError(400, `"${key}" must be a string`);
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}

export function requiredString(args: ApiArgs, key: string): string {
  const value = optionalString(args, key);
  if (value === undefined) throw new ApiError(400, `"${key}" is required`);
  return value;
}

export function optionalBoolean(args: ApiArgs, key: string): boolean | undefined {
  const value = args[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value === "boolean") return value;
  if (value === "true") return true;
  if (value === "false") return false;
  throw new ApiError(400, `"${key}" must be a boolean`);
}

export function optionalInteger(args: ApiArgs, key: string): number | undefined {
  const value = args[key];
  if (value === undefined || value === null || value === "") return undefined;
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(n)) throw new ApiError(400, `"${key}" must be an integer`);
  return n;
}

export function optionalStringArray(args: ApiArgs, key: string): Array<string> {
  const value = args[key];
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.some((v) => typeof v !== "string")) {
    throw new ApiError(400, `"${key}" must be an array of strings`);
  }
  return value.map((v: string) => v.trim()).filter((v) => v !== "");
}

/* Lookups */

function matchByIdOrTitle<T extends { id?: string; title?: string }>(
  items: Array<T>,
  ref: string,
  kind: string
): T | undefined {
  const byId = items.find((item) => item.id === ref);
  if (byId) return byId;
  const wanted = ref.toLowerCase();
  const exact = items.filter((item) => (item.title ?? "").toLowerCase() === wanted);
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) {
    throw new ApiError(400, `${kind} "${ref}" is ambiguous, use its id`, exact.map((i) => ({ id: i.id, title: i.title })));
  }
  const partial = items.filter((item) => (item.title ?? "").toLowerCase().includes(wanted));
  if (partial.length === 1) return partial[0];
  if (partial.length > 1) {
    throw new ApiError(400, `${kind} "${ref}" is ambiguous, use its id`, partial.map((i) => ({ id: i.id, title: i.title })));
  }
  return undefined;
}

/** Board by id, exact title or unique part of the title (case-insensitive). */
export function findBoard(boards: Array<Board>, ref: string): Board {
  const board = matchByIdOrTitle(boards, ref, "board");
  if (!board) throw new ApiError(404, `board not found: ${ref}`);
  return board;
}

/**
 * Column by id or title; without ref the quick capture inbox (if it is in this board), else the
 * first column whose title looks like an inbox, else the first column.
 */
export function findColumn(board: Board, ref: string | undefined, inboxColumnId?: string): Column {
  const columns = board.columns ?? [];
  if (ref) {
    const column = matchByIdOrTitle(columns, ref, "column");
    if (!column) throw new ApiError(404, `column not found in board "${board.title}": ${ref}`);
    return column;
  }
  const column =
    (inboxColumnId ? columns.find((c) => c.id === inboxColumnId) : undefined) ??
    columns.find((c) => INBOX_COLUMN.test(c.title ?? "")) ??
    columns[0];
  if (!column) throw new ApiError(409, `board "${board.title}" has no columns`);
  return column;
}

export interface CardLocation {
  board: Board;
  column: Column;
  card: Card;
}

/** Active (not archived) card by id, optionally restricted to one board. */
export function findActiveCard(boards: Array<Board>, cardId: string, boardRef?: string): CardLocation {
  const candidates = boardRef ? [findBoard(boards, boardRef)] : boards;
  for (const board of candidates) {
    for (const column of board.columns ?? []) {
      const card = (column.cards ?? []).find((c) => c?.id === cardId);
      if (card) return { board, column, card };
    }
  }
  throw new ApiError(404, `card not found: ${cardId}`);
}

/* Output */

export function formatLocalDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * "YYYY-MM-DD" becomes noon local time (the calendar day survives time zone shifts),
 * other values are parsed as date-time; null/undefined/"" = no due date.
 */
export function parseApiDueDate(value: unknown): Date | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string") throw new ApiError(400, `"dueDate" must be a string (YYYY-MM-DD)`);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  const date = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0) : parseDueDate(value);
  if (!date || Number.isNaN(date.getTime())) throw new ApiError(400, `invalid dueDate: ${value}`);
  return date;
}

export interface CardSummary {
  id: string | undefined;
  boardId: string;
  boardTitle: string;
  columnId: string;
  columnTitle: string;
  archived?: boolean;
  name: string;
  description?: string;
  color?: string;
  dueDate?: string;
  dueDateCompleted?: boolean;
  completedAt?: string;
  tags: Array<string>;
  tasks: Array<{ id: string | undefined; name: string; finished: boolean }>;
  links: Array<{ url: string; title?: string }>;
  documents: Array<string>;
  source?: CardSource;
}

export function summarizeCard(
  board: Board,
  columnId: string,
  columnTitle: string,
  card: Card,
  options: { archived?: boolean; fullDescription?: boolean } = {}
): CardSummary {
  const text = card.description ? stripHtml(card.description).replace(/\s+/g, " ").trim() : "";
  const due = parseDueDate(card.dueDate);
  const summary: CardSummary = {
    id: card.id,
    boardId: board.id,
    boardTitle: board.title,
    columnId,
    columnTitle,
    name: card.name ?? "",
    tags: (card.tags ?? []).map((t) => t?.text ?? "").filter(Boolean),
    tasks: (card.tasks ?? []).map((t) => ({ id: t?.id, name: t?.name ?? "", finished: !!t?.finished })),
    links: (card.links ?? []).map((l) => (l.title ? { url: l.url, title: l.title } : { url: l.url })),
    documents: (card.documents ?? []).map((d) => d.path),
  };
  if (options.archived) summary.archived = true;
  if (text) {
    summary.description =
      options.fullDescription || text.length <= DESCRIPTION_PREVIEW_LENGTH
        ? text
        : `${text.slice(0, DESCRIPTION_PREVIEW_LENGTH)}…`;
  }
  if (card.color) summary.color = card.color;
  if (due) summary.dueDate = formatLocalDate(due);
  if (card.isDueDateCompleted) summary.dueDateCompleted = true;
  if (card.completedAt) summary.completedAt = card.completedAt;
  if (card.source) summary.source = { path: card.source.path, row: card.source.row };
  return summary;
}

/** Every card of the boards with its column, archived cards after the active ones. */
export function allCards(
  boards: Array<Board>,
  includeArchived: boolean
): Array<{ board: Board; columnId: string; columnTitle: string; card: Card; archived: boolean }> {
  const result: Array<{ board: Board; columnId: string; columnTitle: string; card: Card; archived: boolean }> = [];
  for (const board of boards) {
    for (const column of board.columns ?? []) {
      for (const card of column.cards ?? []) {
        if (card) result.push({ board, columnId: column.id, columnTitle: column.title, card, archived: false });
      }
    }
    if (!includeArchived) continue;
    for (const entry of board.archivedCards ?? []) {
      if (entry?.card) {
        result.push({ board, columnId: entry.columnId, columnTitle: entry.columnTitle, card: entry.card, archived: true });
      }
    }
  }
  return result;
}

export function parseSource(value: unknown): CardSource | undefined {
  if (value === undefined || value === null) return undefined;
  const source = value as { path?: unknown; row?: unknown };
  const row = typeof source.row === "number" ? source.row : Number(source.row);
  if (typeof source.path !== "string" || source.path.trim() === "" || !Number.isInteger(row)) {
    throw new ApiError(400, `"source" must be { "path": string, "row": integer }`);
  }
  return { path: source.path.trim(), row };
}

/** The card (active or archived) that was created from the same source, if any. */
export function findCardBySource(boards: Array<Board>, source: CardSource): CardSummary | null {
  const wantedPath = normalizeDocumentPath(source.path);
  for (const entry of allCards(boards, true)) {
    const s = entry.card.source;
    if (s && Number(s.row) === source.row && normalizeDocumentPath(s.path) === wantedPath) {
      return summarizeCard(entry.board, entry.columnId, entry.columnTitle, entry.card, { archived: entry.archived });
    }
  }
  return null;
}

export function isAllowedCardColor(color: string): boolean {
  return /^#[0-9a-f]{6}$/i.test(color) || CARD_COLOR_CLASSES.includes(color);
}

export function isMarkdownPath(path: string): boolean {
  return /\.(md|markdown)$/i.test(path);
}

export function isAbsolutePath(path: string): boolean {
  return /^[a-z]:[\\/]/i.test(path) || path.startsWith("\\\\") || path.startsWith("/");
}

/* Operations: names shared by REST routes and MCP tools */

export type OperationName =
  | "status"
  | "list_boards"
  | "list_cards"
  | "get_card"
  | "create_card"
  | "add_task"
  | "set_task_finished"
  | "add_document";

export type OperationExecutor = (name: OperationName, args: ApiArgs) => Promise<unknown>;

const OPERATION_NAMES: ReadonlyArray<OperationName> = [
  "status",
  "list_boards",
  "list_cards",
  "get_card",
  "create_card",
  "add_task",
  "set_task_finished",
  "add_document",
];

export function isOperationName(value: unknown): value is OperationName {
  return typeof value === "string" && (OPERATION_NAMES as ReadonlyArray<string>).includes(value);
}

/* REST */

function parseJsonBody(body: string): ApiArgs {
  if (body.trim() === "") return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    throw new ApiError(400, "request body is not valid JSON");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new ApiError(400, "request body must be a JSON object");
  }
  return parsed as ApiArgs;
}

function queryArgs(query: string): ApiArgs {
  const args: ApiArgs = {};
  for (const [key, value] of new URLSearchParams(query)) args[key] = value;
  return args;
}

interface Route {
  method: string;
  pattern: RegExp;
  operation: OperationName;
  // maps path parameters and query/body to the operation arguments
  args: (params: Array<string>, query: ApiArgs, body: ApiArgs) => ApiArgs;
  created?: boolean;
}

const ROUTES: Array<Route> = [
  { method: "GET", pattern: /^\/api\/v1\/status$/, operation: "status", args: () => ({}) },
  {
    method: "GET",
    pattern: /^\/api\/v1\/boards$/,
    operation: "list_boards",
    args: (_p, q) => ({ includeCards: q.cards ?? q.includeCards, includeArchived: q.archived ?? q.includeArchived }),
  },
  {
    method: "GET",
    pattern: /^\/api\/v1\/cards$/,
    operation: "list_cards",
    args: (_p, q) => ({
      board: q.board,
      column: q.column,
      query: q.q ?? q.query,
      includeArchived: q.archived ?? q.includeArchived,
      limit: q.limit,
    }),
  },
  { method: "POST", pattern: /^\/api\/v1\/cards$/, operation: "create_card", args: (_p, _q, b) => b, created: true },
  {
    method: "GET",
    pattern: /^\/api\/v1\/cards\/([^/]+)$/,
    operation: "get_card",
    args: ([card], q) => ({ card, board: q.board }),
  },
  {
    method: "POST",
    pattern: /^\/api\/v1\/cards\/([^/]+)\/tasks$/,
    operation: "add_task",
    args: ([card], _q, b) => ({ ...b, card }),
    created: true,
  },
  {
    method: "PATCH",
    pattern: /^\/api\/v1\/cards\/([^/]+)\/tasks\/([^/]+)$/,
    operation: "set_task_finished",
    args: ([card, task], _q, b) => ({ ...b, card, task }),
  },
  {
    method: "POST",
    pattern: /^\/api\/v1\/cards\/([^/]+)\/documents$/,
    operation: "add_document",
    args: ([card], _q, b) => ({ ...b, card }),
    created: true,
  },
];

function errorResponse(err: unknown): LocalApiResponse {
  if (err instanceof ApiError) {
    const body: Record<string, unknown> = { error: err.message };
    if (err.details !== undefined) body.details = err.details;
    return { status: err.status, body };
  }
  console.warn("Local API request failed:", err);
  return { status: 500, body: { error: "internal error" } };
}

async function handleRest(request: LocalApiRequest, execute: OperationExecutor): Promise<LocalApiResponse> {
  const method = request.method.toUpperCase();
  const matching = ROUTES.filter((r) => r.pattern.test(request.path));
  if (matching.length === 0) return { status: 404, body: { error: `unknown route: ${request.path}` } };
  const route = matching.find((r) => r.method === method);
  if (!route) {
    return { status: 405, body: { error: `method ${method} not allowed, use ${matching.map((r) => r.method).join(", ")}` } };
  }
  try {
    const params = (route.pattern.exec(request.path) ?? []).slice(1).map((p) => decodeURIComponent(p));
    const body = method === "GET" ? {} : parseJsonBody(request.body);
    const args = route.args(params, queryArgs(request.query), body);
    const result = await execute(route.operation, args);
    const dryRun = args.dryRun === true || args.dryRun === "true";
    return { status: route.created && !dryRun ? 201 : 200, body: result };
  } catch (err) {
    return errorResponse(err);
  }
}

/* MCP (Streamable HTTP transport, JSON responses only, no sessions) */

const boardRefSchema = { type: "string", description: "Board id or title (exact or unique part, case-insensitive)" };
const cardRefSchema = { type: "string", description: "Card id" };
const dryRunSchema = { type: "boolean", description: "Only validate and show what would change" };

export const MCP_TOOLS = [
  {
    name: "list_boards",
    description:
      "Lists all Kanri boards with their columns (id, title, done column, card count) and tags. " +
      "With includeCards the columns also contain card summaries.",
    inputSchema: {
      type: "object",
      properties: {
        includeCards: { type: "boolean", description: "Include card summaries per column" },
        includeArchived: { type: "boolean", description: "With includeCards: also list archived cards per board" },
      },
    },
  },
  {
    name: "list_cards",
    description:
      "Lists or searches cards. Filters are combined; query matches all words against title, " +
      "description, tasks, tags, links and document file names.",
    inputSchema: {
      type: "object",
      properties: {
        board: boardRefSchema,
        column: { type: "string", description: "Column id or title (requires board)" },
        query: { type: "string", description: "Search words (at least 2 characters)" },
        includeArchived: { type: "boolean", description: "Also search archived cards" },
        limit: { type: "integer", description: `Maximum number of cards (default ${DEFAULT_LIST_LIMIT})` },
      },
    },
  },
  {
    name: "get_card",
    description: "Returns one card with its full description, tasks, tags, links, documents and source.",
    inputSchema: {
      type: "object",
      properties: { card: cardRefSchema, board: boardRefSchema },
      required: ["card"],
    },
  },
  {
    name: "create_card",
    description:
      "Creates a card. Without column it goes to the quick capture inbox, a column named like " +
      "Inbox/Backlog/To Do, or the first column; new cards are added at the top. Missing tags are " +
      "created in the board. A card with the same source (path + row) is not created twice.",
    inputSchema: {
      type: "object",
      properties: {
        board: boardRefSchema,
        column: { type: "string", description: "Column id or title" },
        name: { type: "string", description: "Card title" },
        description: { type: "string", description: "Plain text, line breaks become paragraphs" },
        dueDate: { type: "string", description: "Due date YYYY-MM-DD" },
        tags: { type: "array", items: { type: "string" }, description: "Tag texts" },
        tasks: { type: "array", items: { type: "string" }, description: "Task names (unfinished)" },
        links: {
          type: "array",
          items: {
            type: "object",
            properties: { url: { type: "string" }, title: { type: "string" } },
            required: ["url"],
          },
        },
        documents: { type: "array", items: { type: "string" }, description: "Absolute paths of Markdown files" },
        color: { type: "string", description: `Hex color #rrggbb or one of ${CARD_COLOR_CLASSES.join(", ")}` },
        source: {
          type: "object",
          description: "Origin of the card, e.g. meeting summary file and action point number",
          properties: { path: { type: "string" }, row: { type: "integer" } },
          required: ["path", "row"],
        },
        addToTop: { type: "boolean", description: "Default true" },
        allowDuplicate: { type: "boolean", description: "Create even if a card with the same source exists" },
        dryRun: dryRunSchema,
      },
      required: ["board", "name"],
    },
  },
  {
    name: "add_task",
    description: "Adds an unfinished task to a card. A task with the same name (case-insensitive) is not added twice.",
    inputSchema: {
      type: "object",
      properties: { card: cardRefSchema, board: boardRefSchema, name: { type: "string" }, dryRun: dryRunSchema },
      required: ["card", "name"],
    },
  },
  {
    name: "set_task_finished",
    description: "Marks a task of a card as finished (or unfinished with finished = false).",
    inputSchema: {
      type: "object",
      properties: {
        card: cardRefSchema,
        board: boardRefSchema,
        task: { type: "string", description: "Task id" },
        finished: { type: "boolean", description: "Default true" },
        dryRun: dryRunSchema,
      },
      required: ["card", "task"],
    },
  },
  {
    name: "add_document",
    description: "Links a Markdown file (absolute path) to a card. A path is linked at most once per card.",
    inputSchema: {
      type: "object",
      properties: { card: cardRefSchema, board: boardRefSchema, path: { type: "string" }, dryRun: dryRunSchema },
      required: ["card", "path"],
    },
  },
];

const MCP_INSTRUCTIONS =
  "Kanri is the user's offline kanban board. Use list_boards to find board and column ids, " +
  "list_cards to search, create_card/add_task/set_task_finished/add_document to change cards. " +
  "Changes appear in the running app immediately.";

type JsonRpcId = string | number | null;

interface JsonRpcMessage {
  jsonrpc?: string;
  id?: JsonRpcId;
  method?: unknown;
  params?: unknown;
}

function rpcResult(id: JsonRpcId, result: unknown) {
  return { jsonrpc: "2.0", id, result };
}

function rpcError(id: JsonRpcId, code: number, message: string) {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

async function handleMcpMessage(
  message: JsonRpcMessage,
  execute: OperationExecutor,
  serverVersion: string
): Promise<unknown | null> {
  if (!message || typeof message !== "object" || typeof message.method !== "string") {
    return rpcError(message?.id ?? null, -32600, "invalid request");
  }
  // notifications (no id) and responses get no answer
  if (message.id === undefined) return null;
  const id = message.id;
  const params = (message.params && typeof message.params === "object" ? message.params : {}) as Record<string, unknown>;

  switch (message.method) {
    case "initialize": {
      const requested = typeof params.protocolVersion === "string" ? params.protocolVersion : "";
      const protocolVersion = MCP_PROTOCOL_VERSIONS.includes(requested) ? requested : MCP_PROTOCOL_VERSIONS[0];
      return rpcResult(id, {
        protocolVersion,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "kanri", version: serverVersion },
        instructions: MCP_INSTRUCTIONS,
      });
    }
    case "ping":
      return rpcResult(id, {});
    case "tools/list":
      return rpcResult(id, { tools: MCP_TOOLS });
    case "tools/call": {
      const name = params.name;
      if (!isOperationName(name) || name === "status") return rpcError(id, -32602, `unknown tool: ${String(name)}`);
      const args = (params.arguments && typeof params.arguments === "object" ? params.arguments : {}) as ApiArgs;
      try {
        const result = await execute(name, args);
        return rpcResult(id, { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] });
      } catch (err) {
        const { body } = errorResponse(err);
        return rpcResult(id, { content: [{ type: "text", text: JSON.stringify(body, null, 2) }], isError: true });
      }
    }
    default:
      return rpcError(id, -32601, `method not found: ${message.method}`);
  }
}

async function handleMcp(
  request: LocalApiRequest,
  execute: OperationExecutor,
  serverVersion: string
): Promise<LocalApiResponse> {
  if (request.method.toUpperCase() !== "POST") {
    // no server-initiated stream (GET) and no sessions (DELETE)
    return { status: 405, body: { error: "use POST" } };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(request.body);
  } catch {
    return { status: 400, body: rpcError(null, -32700, "parse error") };
  }
  if (Array.isArray(parsed)) {
    const answers = (await Promise.all(parsed.map((m) => handleMcpMessage(m, execute, serverVersion)))).filter(
      (a) => a !== null
    );
    return answers.length === 0 ? { status: 202, body: null } : { status: 200, body: answers };
  }
  const answer = await handleMcpMessage(parsed as JsonRpcMessage, execute, serverVersion);
  return answer === null ? { status: 202, body: null } : { status: 200, body: answer };
}

/** Entry point: routes a forwarded HTTP request to the MCP endpoint or a REST route. */
export function handleLocalApiRequest(
  request: LocalApiRequest,
  execute: OperationExecutor,
  serverVersion: string
): Promise<LocalApiResponse> {
  if (request.path === "/mcp") return handleMcp(request, execute, serverVersion);
  return handleRest(request, execute);
}
