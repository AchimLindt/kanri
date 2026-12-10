<!--
SPDX-FileCopyrightText: Copyright (c) 2026 Achim Lindt

SPDX-License-Identifier: CC0-1.0
-->

# Lokale API (REST + MCP)

Stand: 2026-12-10, Branch `feat/local-api`.

## 1. Ziel

Externe Werkzeuge (Claude-Skills wie summarize-meeting, Claude Code über MCP, eigene Skripte) sollen Karten abfragen und anlegen können, **während Kanri läuft**. Bisher schrieben Skills direkt in `.kanri.dat`; das ging nur bei geschlossenem Kanri, weil der Auto-Save des Boards-Stores die Datei sonst überschreibt.

## 2. Entscheidungen

| Thema | Entscheidung |
|---|---|
| Transport | HTTP-Server in der Rust-Hülle (`tiny_http`), nur `127.0.0.1` |
| Fachlogik | bleibt im Frontend: Rust reicht jede Anfrage als Event `local-api:request` an das Hauptfenster weiter, das Frontend antwortet über den Command `local_api_respond`; Änderungen laufen über Store-Actions → Auto-Save, offene Board-Seiten aktualisieren sich sofort |
| MCP | Endpunkt `/mcp`, Streamable-HTTP-Transport, nur JSON-Antworten (kein SSE, keine Sessions); Protokollversionen 2024-11-05 bis 2025-11-25 |
| REST | `/api/v1/...` für Skripte (curl, Node) |
| Auth | Bearer-Token (64 Hex-Zeichen, 256 Bit), beim ersten Start erzeugt, in den Einstellungen sichtbar/kopierbar/neu erzeugbar |
| Schutz gegen Browser | `Host` muss `127.0.0.1:<port>` oder `localhost:<port>` sein (DNS-Rebinding); Anfragen mit `Origin`-Header werden abgelehnt; kein CORS |
| Limits | Body ≤ 1 MiB, UTF-8; Antwort des Frontends nach 15 s, sonst 503 |
| Default | aktiviert, Port 41785 (änderbar 1024–65535) |
| Discovery | Solange der Server läuft, steht `%APPDATA%\tech.trobonox.kanri\local-api.json` (`url`, `mcpUrl`, `port`, `token`, `pid`); gelöscht beim Stoppen und beim Beenden |
| Läuft Kanri nicht | API nicht erreichbar; Skripte dürfen dann wie bisher die Datei schreiben |

## 3. Operationen

Gemeinsame Operationsschicht (`composables/useLocalApi.ts` → `createLocalApiOperations`), REST und MCP-Tools rufen dieselben Funktionen.

Board-Referenzen: id, exakter Titel oder eindeutiger Teil des Titels (ohne Groß-/Kleinschreibung); mehrdeutig → 400 mit Kandidaten. Spalten ebenso. Karten nur über die id.

| Operation / MCP-Tool | REST | Zweck |
|---|---|---|
| `status` (nur REST) | `GET /api/v1/status` | App, Version, Anzahl Boards |
| `list_boards` | `GET /api/v1/boards?cards=true&archived=true` | Boards, Spalten (id, Titel, Erledigt-Spalte, Schnellerfassungs-Eingang, Kartenzahl), Tags; optional Kartenübersichten |
| `list_cards` | `GET /api/v1/cards?board=&column=&q=&archived=&limit=` | Filtern/Suchen (alle Wörter in Titel, Beschreibung, Aufgaben, Tags, Links, Dokument-Dateinamen), Trennkarten ausgenommen, Default-Limit 200 (max. 1000), Antwort `{ total, cards }` |
| `get_card` | `GET /api/v1/cards/:id?board=` | Karte inkl. Archiv, volle Beschreibung |
| `create_card` | `POST /api/v1/cards` → 201 | siehe §4 |
| `add_task` | `POST /api/v1/cards/:id/tasks` → 201 | Aufgabe anhängen; gleicher Name (ohne Groß-/Kleinschreibung) → 409 |
| `set_task_finished` | `PATCH /api/v1/cards/:id/tasks/:taskId` | `finished` (Default `true`); Aufgabe über id oder exakten Namen |
| `add_document` | `POST /api/v1/cards/:id/documents` → 201 | Markdown-Datei (absoluter Pfad, `.md`/`.markdown`) verknüpfen, doppelte Pfade werden ignoriert (`alreadyLinked`) |

Alle ändernden Operationen kennen `dryRun: true` (nur prüfen, Status 200). Fehler: `{ error, details? }` mit 400/404/405/409; im MCP als Tool-Ergebnis mit `isError: true`.

Kartenübersicht (`CardSummary`): `id, boardId, boardTitle, columnId, columnTitle, archived?, name, description?` (Klartext, in Listen auf 200 Zeichen gekürzt), `color?, dueDate?` (YYYY-MM-DD lokal), `dueDateCompleted?, completedAt?, tags[], tasks[{id,name,finished}], links[{url,title?}], documents[], source?`.

## 4. Karte anlegen

Felder: `board` (Pflicht), `column`, `name` (Pflicht, max. 500 Zeichen), `description` (Klartext, Zeilen → Absätze, HTML wird escaped), `dueDate` (`YYYY-MM-DD` → 12:00 Uhr lokal), `tags` (Texte; vorhandene Board-Tags werden wiederverwendet, fehlende angelegt), `tasks` (Namen), `links` (`[{url,title?}]` oder Strings, Normalisierung wie im Dialog), `documents` (absolute Markdown-Pfade), `color` (Hex oder eine der Swatch-Klassen), `source` (`{path,row}`), `addToTop` (Default `true`), `allowDuplicate`, `dryRun`.

- Ohne `column`: Schnellerfassungs-Eingang, falls er in diesem Board liegt, sonst erste Spalte mit Titel wie Inbox/Backlog/To Do/Offen/Neu/Eingang, sonst erste Spalte.
- Gleiche `source` (normalisierter Pfad + Zeile) in einer aktiven oder archivierten Karte → 409 mit der vorhandenen Karte, außer `allowDuplicate`.
- Anlegen über `boards.createCard`, damit Spalten-Hooks (Standardfarbe, Erledigt-Spalte) greifen.

## 5. Komponenten

- `src-tauri/src/local_api.rs`: Server, Prüfungen, Weiterleitung, Discovery-Datei; Commands `local_api_start(port, token)` (idempotent bei gleichen Werten, sonst Neustart), `local_api_stop`, `local_api_respond(id, status, body)`; alle drei nur aus dem Hauptfenster. `exit_app` ruft `local_api::shutdown`.
- `utils/localApi.ts` (rein): Konstanten, Port-/Token-Helfer, Lookups, `summarizeCard`, REST-Routing, MCP-Handler und Tool-Definitionen (`MCP_TOOLS`).
- `composables/useLocalApi.ts`: Operationen und `useLocalApiHost()` (im Layout nach `boards.init()` gestartet; startet/stoppt den Server bei Änderung von Aktivierung, Port oder Token; antwortet 503, solange die Boards nicht geladen sind).
- `stores/settings.ts`: `localApiEnabled`, `localApiPort`, `localApiToken` (persistiert), `localApiStatus` (nicht persistiert).
- `pages/settings.vue`: Abschnitt „Lokale API" mit Schalter, Status, Port, Token (anzeigen/kopieren/neu erzeugen) und kopierbarem `claude mcp add`-Befehl.

## 6. Nutzung

Claude Code (einmalig):

```bash
claude mcp add --scope user --transport http kanri http://127.0.0.1:41785/mcp --header "Authorization: Bearer <token>"
```

Skript:

```bash
TOKEN=$(node -p "require(process.env.APPDATA + '/tech.trobonox.kanri/local-api.json').token")
curl -s -H "Authorization: Bearer $TOKEN" "http://127.0.0.1:41785/api/v1/cards?q=angebot"
curl -s -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"board":"Arbeit","name":"Angebot prüfen","dueDate":"2026-12-15"}' http://127.0.0.1:41785/api/v1/cards
```

## 7. Nicht im Umfang

Karten löschen, verschieben oder umbenennen, Boards/Spalten anlegen, Beschreibung als HTML/Markdown, Server-Sent Events, Remote-Zugriff.

## 8. Manueller Test

1. Kanri starten → Einstellungen zeigen „Läuft unter http://127.0.0.1:41785", `local-api.json` existiert.
2. `GET /api/v1/status` ohne Token → 401; mit Token → 200; mit `Origin: http://evil` → 403.
3. Karte per `POST /api/v1/cards` anlegen → erscheint sofort im offenen Board, bleibt nach Neustart erhalten.
4. Gleiche Anfrage mit derselben `source` → 409.
5. `claude mcp add …` ausführen, in Claude Code `/mcp` → Server `kanri` verbunden, Tools sichtbar; Karte über Claude anlegen.
6. Port ändern → Status zeigt neuen Port; belegten Port wählen → Fehlermeldung.
7. API ausschalten → Anfragen scheitern (Verbindung abgelehnt), `local-api.json` ist weg.
8. Kanri über Tray „Beenden" → `local-api.json` ist weg.
