<!--
SPDX-FileCopyrightText: Copyright (c) 2026 Achim Lindt

SPDX-License-Identifier: CC0-1.0
-->

# Kanri – Architekturüberblick

Stand: 2026-11-03, Fork-Basis upstream `main` @ 48f19e3 (v0.8.2).
Zweck: schnelle Orientierung für Änderungen im privaten Fork. Bei Abweichungen gilt der Code.

## 1. Was Kanri ist

Offline-Kanban-Desktop-App: **Tauri 2** (Rust-Shell, `src-tauri/`) + **Nuxt 4 / Vue 3** SPA (`ssr: false`).
Die gesamte Fachlogik liegt im Frontend; Rust ist nur die Hülle (Fenster, Tray-Icon, lokaler HTTP-Server als Brücke für die API, Plugins: store, fs, dialog, log, opener, autostart, os, notification, global-shortcut).
Persistenz: eine JSON-Datei `.kanri.dat` im App-Data-Verzeichnis über `@tauri-apps/plugin-store` (`LazyStore`).

```
src-tauri/            Rust-Shell, tauri.conf.json, capabilities
app.vue               Root, leitet console.* an Tauri-Log weiter
layouts/default.vue   Lädt alle Stores, setzt Theme-CSS-Variablen, Sidebar; Teleport-Ziel ".default-layout"
layouts/capture.vue   Layout des Schnellerfassungs-Fensters (ohne Sidebar, ohne Store)
pages/                index (Board-Übersicht), kanban/[id] (Board-Ansicht), kanban/archive/[id] (Archiv, Route /kanban/:id/archive),
                      document (Markdown-Editor), search (Volltextsuche), today (Tagesansicht), capture (Schnellerfassungs-Fenster),
                      settings, import, licenses/*
components/           kanban/*, modal/*, document/*, icon/*, generische (Dropdown, Modal, Tooltip, HexColorInput, ...)
composables/          useBoard (Board-Fassade), useBackgroundImage, useContextMenuClasses, useDocumentHistory, useSearch,
                      useCardArchive, useReminders, useWindowLifecycle, useQuickCapture, useLocalApi
stores/               Pinia: boards, settings, theme, layout, tauriStore
types/                kanban-types.d.ts (Domänentypen), json-schemas.ts (zod, für Import)
utils/                colorUtils, drag-n-drop, emitter (mitt), exampleData, idGenerator, sorting, themes, iconManager,
                      documentPaths, markdownLint, cardLinks, search, cardArchive, reminders, quickCapture, themeCssVars,
                      localApi
i18n/locales/*.json   11 Sprachen, Fallback en
assets/css/           global.css, scrollbars.css (Theme-Klassen liegen in layouts/default.vue <style>)
```

## 2. Datenmodell (`types/kanban-types.d.ts`)

```
Board { id, title, columns: Column[], background?: {src, blur, brightness}|null,
        globalTags?: Tag[]|null, lastEdited?, createdAt?, archivedCards?: ArchivedCard[] }
Column { id, title, cards: Card[], defaultCardColor?, backgroundColor?, collapsed?, isDoneColumn? }
Card { id?, name, description? (HTML aus tiptap), color?, dueDate?, isDueDateCounterRelative?,
       isDueDateCompleted?, tasks?: Task[], tags?: Tag[]|null, documents?: CardDocument[]|null,
       links?: CardLink[]|null, completedAt? (ISO), reminderLeadTime?, remindersSent?, source? }
ArchivedCard { card: Card, columnId, columnTitle, archivedAt (ISO) }
Tag { id?, text, color?, style? }            Task { id?, finished, name }
CardDocument { id, path }                    (absoluter Pfad einer .md-Datei)
CardLink { id, url, title? }                 (http/https/mailto-URL, optionaler Anzeigename)
RemindersSent { lead?, due?, overdue? }      (ISO-Zeitstempel der gesendeten Erinnerung je Stufe)
CardSource { path, row }                     (Herkunft: Markdown-Datei und Zeile eines Action Points)
```

- **IDs**: `generateUniqueID()` (cuid2). `Card.id` ist historisch optional; `Column.vue` ergänzt fehlende IDs beim Mount.
- **`Card.color`** ist ein String in einem von zwei Formaten: Tailwind-Klasse (`bg-pink-600`, `bg-elevation-2` = Standard) **oder** Hex (`#rrggbb`). Leerer String/undefined = Standard. Konsumenten unterscheiden per `startsWith("#")` (Klasse → `:class`, Hex → `:style`). Dieses Muster für neue Farbfelder beibehalten.
- **Sondername** `---`: Karte wird als Trennlinie gerendert.
- **`Column.collapsed`**: `true` = Spalte eingeklappt (nur Header sichtbar), fehlend/`undefined` = ausgeklappt. Gesetzt über `setColumnCollapsed`, persistiert per Auto-Save (Spec: `docs/specs/column-collapse.md`).
- **`Card.documents`**: Verweise auf Markdown-Dateien im Dateisystem; die Board-Daten enthalten nur Pfade, nie den Text. Ein Pfad je Karte höchstens einmal (Vergleich über `normalizeDocumentPath` aus `utils/documentPaths.ts`). Duplizieren kopiert die Verweise, Löschen/Entfernen fasst die Dateien nie an (Spec: `docs/specs/card-documents.md`).
- **`Card.links`**: Web-Links, die per `openUrl` im Standardbrowser geöffnet werden. Die URL wird vor dem Speichern mit `normalizeLinkUrl` (`utils/cardLinks.ts`) normalisiert: ohne Schema `https://` davor, nur `http`, `https`, `mailto`; beim Öffnen wird das Schema erneut geprüft. Doppelte URLs sind erlaubt. Anzeigename über `linkDisplayName` (Titel, sonst Host + Pfad). Duplizieren kopiert die Links (Spec: `docs/specs/card-links.md`).
- **Erledigt-Spalte und Archiv** (Spec: `docs/specs/card-archive.md`): `Column.isDoneColumn` markiert höchstens eine Spalte je Board (`setDoneColumn`). `Card.completedAt` ist genau dann gesetzt, wenn die Karte in der Erledigt-Spalte liegt (gesetzt beim Eintritt zusammen mit `isDueDateCompleted = true`, gelöscht beim Eintritt in eine andere Spalte); künftige Features (Reminder) nutzen das als „erledigt"-Signal. `Board.archivedCards` hält archivierte Karten unverändert samt Herkunftsspalte (ID und Titel zum Archivierungszeitpunkt); sie liegen außerhalb von `columns`, Code, der „alle Karten eines Boards" braucht (Suche, Dokument-Historie, künftige Auswertungen), muss das Archiv separat einbeziehen. Archivierte Karten werden nie automatisch gelöscht.
- **Reminder** (Spec: `docs/specs/reminders.md`): `Card.reminderLeadTime` (`"none" | "1d" | "3d" | "7d"`) überschreibt die globale Einstellung, fehlt = global. `Card.remindersSent` vermerkt je Stufe (`lead`, `due`, `overdue`), wann benachrichtigt wurde; jede Änderung des Fälligkeitsdatums über `setCardDueDate` löscht es. Fälligkeit gilt tagesgenau in lokaler Zeit; „erledigt" ist `isDueDateCompleted` oder `completedAt`.
- **`Card.source`**: Herkunft einer Karte (`{ path, row }`), gesetzt vom Summarize-Meeting-Skill des Nutzers außerhalb der App (über die lokale API, §6f, bei geschlossenem Kanri direkt in `.kanri.dat`); Kanri zeigt es nicht an, erhält es bei Export/Import und kopiert es beim Duplizieren nicht mit (eine Herkunft je Karte).
- **zod-Schemas** (`types/json-schemas.ts`) spiegeln die Typen und werden nur beim **Import** (`pages/import.vue`) angewendet. zod strippt unbekannte Keys → neue Felder müssen dort ergänzt werden, sonst gehen sie beim Re-Import verloren. `kanriJsonSchema` = komplettes `.kanri.dat`.
- Der Tauri-Store speichert die Objekte wie sie sind; neue optionale Felder sind damit automatisch rückwärtskompatibel (alte Daten haben `undefined`).

## 3. State & Persistenz

### `stores/boards.ts` – die einzige Wahrheit für Boards
- State: `boards: Board[]`, `pins`, `initialized`. Getter `boardById(id)`.
- `init()` lädt einmalig aus dem Tauri-Store und richtet **Auto-Save** ein: `$subscribe(..., {deep: true})` → 100 ms debounced `save()` (schreibt `boards` + `pins`). **Jede Mutation am Store-State wird also automatisch persistiert**, es gibt keinen expliziten Save-Aufruf in der UI.
- Actions mutieren in place und setzen `board.lastEdited`:
  - Board: `upsertBoard`, `removeBoard`, `duplicateBoard`, `renameBoard`, `togglePin`
  - Global Tags: `addGlobalTag`, `removeGlobalTag`, `setGlobalTagColor`, `updateGlobalTagName`, `_propagateGlobalTag` (Vorbild für „Änderung an einer Entität auf viele Karten propagieren")
  - Spalten: `addColumn`, `removeColumn`, `reorderColumns(boardId, nextColumns)`, `setColumnTitle`, `updateColumn`
  - Karten: `createCard(boardId, colId, card, addToTop)`, `duplicateCard`, `deleteCard`, `deleteAllColumnCards`, `mutateCard(boardId, colId, cardId, fn)`, `reorderCards(boardId, colId, nextCards)`, `moveCard(srcBoard, dstBoard, srcCol, dstCol, cardId)`
  - Karten-Dokumente: `addCardDocument` (gibt die id zurück, ignoriert doppelte Pfade), `removeCardDocument`, `setCardDocumentPath`; Getter `findCardDocument(boardId, cardId, docId)` für die Editor-Seite
  - Karten-Links: `addCardLink` (gibt die id zurück), `updateCardLink`, `removeCardLink`; Lookup über den internen Helfer `_findCard(boardId, colId, cardId)`. Validierung passiert vorher im Dialog
  - Fälligkeit/Reminder: `setCardDueDate` (löscht `remindersSent` bei geändertem Datum, weggelassene Flags bleiben), `setCardDueDateCompleted`, `setCardReminderLeadTime` (`null` = global), `markReminderSent` (ohne `lastEdited`); `duplicateCard` entfernt an der Kopie `source` und `remindersSent`
  - Erledigt-Spalte/Archiv: `setDoneColumn(boardId, colId|null)`, `archiveCard`, `archiveAllColumnCards` (ohne Trennkarten), `restoreArchivedCard` (ursprüngliche Spalte, sonst erste; gibt die Zielspalte zurück), `deleteArchivedCard`, `archiveExpiredCards(days, now)` für den Automatiklauf; intern `_archiveCardsAt` (Spalte → Archiv, in Spaltenreihenfolge) und der Eintritts-Hook `_applyDoneColumnState`
- **Karten-Bewegungen landen an genau drei Stellen**: `createCard` (neu), `reorderCards` (Drag & Drop, siehe §5), `moveCard` (Kontextmenü „Move to", auch board-übergreifend). Dort hängen die Spalten-Hooks `_applyColumnDefaultCardColor` und `_applyDoneColumnState`; ein weiterer Eintrittsweg ist `restoreArchivedCard` (ruft `_applyDoneColumnState` ebenfalls). Neue Hooks an allen diesen Stellen ergänzen.

### `composables/useBoard.ts` – Fassade für eine Board-Seite
Bindet `boardId` (Ref) und reicht an den Store durch: `board` (computed), `isPinned`, `init()`, alle Column-/Card-Actions ohne `boardId`-Parameter, plus `setCardName/Description/Color/Tasks/Tags` (via `mutateCard`), `setCardDueDate` (delegiert an die gleichnamige Store-Action) und `setCardReminderLeadTime`. Neue Store-Actions hier spiegeln.

### Weitere Stores
- `settings`: Locale, Animationen, Zoom (`columnZoomLevel` -1..2), Add-to-top-Button, Kartenzähler, Sortierung, `markdownDocumentsFolder` (Startordner der Dokument-Dialoge, `""` = System-Default), `markdownPreviewEnabled` (Vorschau im Editor), `searchDocumentContentsEnabled` (Volltextsuche liest Dokumentinhalte), `archiveAfterDays` (Default 120, `normalizeArchiveAfterDays`), Zeitstempel `documentHistoryLastCleanup` und `cardArchiveLastRun` der täglichen Läufe, `reminderLeadTime` (Default `"1d"`), `startPage` (`"boards" | "today"`), `todaySectionsCollapsed` (Abschnitt → eingeklappt), `minimizeToTray` (Default an), `startMinimized`, `quickCaptureShortcut` (Default `CommandOrControl+Alt+K`, `""` = keins), `quickCaptureBoardId`/`quickCaptureColumnId` (Inbox der Schnellerfassung), `localApiEnabled` (Default an), `localApiPort` (Default 41785), `localApiToken` (beim ersten Laden erzeugt). Jede Action schreibt direkt in den Tauri-Store (kein Auto-Save). Nicht persistiert: `quickCaptureShortcutError` (Registrierung des Kürzels fehlgeschlagen), `localApiStatus` (läuft, URL, Fehler; gesetzt von `useLocalApiHost`), `loaded` (true nach `loadSettings`; `boards.initialized` ist kein Ersatz, weil `pages/index.vue` `boards.init()` vor dem Layout aufruft).
- `theme`: `activeTheme` (dark/light/catppuccin/custom/auto), `colors: Theme`. `layouts/default.vue` mappt `colors` per `themeCssVars` (`utils/themeCssVars.ts`) auf CSS-Variablen (`--elevation-1`, `--text-dim-1`, …) und definiert dort im `<style>` die Utility-Klassen `bg-elevation-1/2/3`, `bg-elevation-2-hover`, `border-elevation-*`, `text-dim-*`, `bg-accent`, `text-buttons`, `bg-primary-darker`.
- `layout`: Sidebar-Flags, Changelog-Anzeige. `tauriStore`: hält die `LazyStore`-Instanz.
- ESLint-Regel `custom/no-store-outside-stores`: `useTauriStore()` nur in `stores/`.

## 4. Komponenten der Board-Ansicht

```
pages/kanban/[id].vue                       Seite: Header (Titel, Buttons, Dropdown), Spalten-Container,
  │                                          alle Modals (v-show), Keyboard-Shortcuts, Confirm-Dialoge
  ├─ smooth-dnd Container (horizontal, group "columns")
  │    └─ Draggable → KanbanColumn (components/kanban/Column.vue)   props: id, title, cardsList, colIndex, zoomLevel, ...
  │         ├─ Header: Titel (Klick = inline edit), Kartenzähler, Dropdown (⋯) mit Spaltenaktionen
  │         ├─ smooth-dnd Container (vertical, group "cards") → Draggable → KanbanCard (Card.vue)
  │         └─ „Add card"-Formular
  ├─ ModalEditCard (components/modal/EditCard.vue)  Farbe, Titel, Beschreibung (tiptap), Tasks, Due Date, Tags
  ├─ ModalCardTags, ModalCustomBackground, ModalRenameBoard, ModalConfirmation (×4)
  └─ KanbanSearchBar, KanbanZoomAdjustment
```

- **Datenfluss**: Props runter, Events hoch. Column/Card emittieren fachliche Events (`addCard`, `reorderCards`, `setCardName`, …), die Seite bindet sie direkt an `useBoard`-Funktionen (`@addCard="board.createCard"`). Column reicht Card-Events mit `props.id` angereichert weiter. Neue Spalten-/Kartenaktionen folgen diesem Weg: Event in Card/Column definieren → in `[id].vue` an `board.xyz` binden → Action in `useBoard` + Store.
- **Column.vue** hält eine lokale Kopie `cards = ref(props.cardsList)` mit Watcher (TODO im Code: entfernen). `provide('columnId')` für `KanbanMoveTo`. Prop `collapsed`: Chevron-Button im Header bzw. Dropdown-Eintrag emittiert `setColumnCollapsed`; eingeklappt werden Karten-Container und „Add card" nicht gerendert, der „Add card"-Modus klappt die Spalte vorher aus. Sehr viele `computed` Zoom-Klassen (`columnSizeClass`, …) – Muster beibehalten, wenn Elemente skalieren sollen.
- **Card.vue** spiegelt `props.card` in lokale Refs (deep watch) und berechnet `cardBackgroundColor` (`card.color || "bg-elevation-2"`), `cardTextColor`/`cardTextColorDim` via `getContrast()` aus `utils/colorUtils` (liefert `text-gray-50` oder eine dunkle Textklasse). Kontextmenü (radix `ContextMenu*`) mit Edit/Move to/Duplicate/Archive/Delete.
- **Erledigt-Spalte in Column.vue**: Prop `isDoneColumn` zeigt ein Häkchen (`CheckCircleIcon`, Tooltip über eine umschließende `span`, weil SVG das `title`-Attribut ignoriert); Dropdown-Einträge markieren/aufheben (`setDoneColumn`) und, nur in der Erledigt-Spalte, „Alle Karten archivieren" (`archiveAllColumnCards`, Rückfrage in `[id].vue`). Das Board-Menü in `[id].vue` führt mit „Archiv (n)" zur Archiv-Seite.
- **EditCard.vue**: Farbwahl = 9 feste Swatches (`bg-pink/red/orange/yellow/green/teal/blue/purple-600`, `bg-elevation-2`) + Custom (`<input type="color">` + `HexColorInput`). Diese Klassennamen stehen wörtlich im Template, damit Tailwind-JIT sie generiert; neue Farbklassen müssen irgendwo wörtlich im Quelltext vorkommen.
- **Modals**: `components/Modal.vue` (fixed overlay, Esc schließt, Enter → `enterKeyPressed`). Die Seite rendert alle Modals dauerhaft mit `v-show`; Inhalt wird über Props/Emitter befüllt. Confirm-Dialoge nutzen `useConfirmDialog` (vueuse) + `emitter.emit("openModalWithCustomDescription")`.
- **Dropdown.vue** (radix DropdownMenu) teleportiert nach `.default-layout`; Items sind `DropdownMenuItem` mit Klassen `bg-elevation-2-hover ... rounded-md px-4 py-1.5`.
- **Dokumente** (`EditCard.vue` → `[id].vue`): Abschnitt „Dokumente" mit Liste, Kontextmenü und Datei-Dialogen; `exists()` wird bei jedem Öffnen des Dialogs geprüft (Signal `editCardModalOpened` über den Emitter, weil das Modal per `v-show` gemountet bleibt). `openDocument` schließt den Dialog und navigiert nach `/document?board=&card=&doc=`. Das Kontextmenü im Modal braucht einen z-index über dem des Modals (`z-[10000001]`).
- **Links** (`EditCard.vue`): Abschnitt „Links" unter „Dokumente" mit Liste (Klick = `openUrl`, Dialog bleibt offen), Kontextmenü (Öffnen, URL kopieren, Bearbeiten, Entfernen ohne Rückfrage) und einem Formular aus URL- und Titelfeld, das im Bearbeiten-Modus „Speichern" zeigt. Kopieren über `navigator.clipboard.writeText` (im WebView verfügbar, `*.localhost` ist sicherer Kontext) mit `execCommand("copy")`-Fallback, kein Clipboard-Plugin. Die Kachel zeigt `PhLink` + Anzahl neben dem Dokument-Indikator.
- **Emitter** (`utils/emitter.ts`, mitt, typisiert): seitenweite Signale (`columnActionDone`, `enableColumnTitleEditing`, `columnDraggingOn/Off`, Modal-Steuerung). Neue Events im `Events`-Typ ergänzen; Listener in `onBeforeUnmount` wieder abmelden.

## 5. Drag & Drop (vue3-smooth-dnd)

- Spalten: Container in `[id].vue`, `onDrop` → `applyDrag(columns, dropResult)` → `board.reorderColumns`.
- Karten: Container pro Column (`group-name="cards"`). Bei spaltenübergreifendem Drag feuert `@drop` **in beiden Spalten**: Quelle mit `{removedIndex: n, addedIndex: null}`, Ziel mit `{removedIndex: null, addedIndex: m, payload: card}`. Jede Spalte ruft `applyDrag(cards, dropResult)` (`utils/drag-n-drop.js`, entfernt/fügt per Payload-Identität bzw. Index) und emittiert `reorderCards(columnId, nextCards)` → Store ersetzt `col.cards`.
- Das Payload-Objekt ist dasselbe reaktive Card-Objekt, das aus der Quellspalte stammt; es wandert also als Referenz in das neue Array.
- Konsequenz: Im Store lässt sich „Karte neu in Spalte angekommen" in `reorderCards` erkennen über `nextCards`-IDs, die vorher nicht in `col.cards` waren. Das ist der robusteste Hook für „beim Verschieben etwas an der Karte ändern" (deckt D&D ab; `moveCard` und `createCard` separat behandeln).
- Suche: `filteredCards` filtert nur die Anzeige; `getChildPayload` mappt den Index zurück.
- Drag wird über Klassen gesteuert (`kanbancard-drag` vs. `nomoredragging`, `draggingEnabled`), bei Inline-Edits deaktiviert.

## 6. Farben & Kontrast (`utils/colorUtils.ts`)

Exporte: `getContrast(hex)` → `"text-gray-50"` oder dunkle Textklasse, `lightenColor`, `hexToRgb`, `rgbToHex`, `rgbToHsl`, `hslToHex`, `cssColorStringToHex`, `getAverageColor` (für Board-Hintergrund). Hat Unit-Tests (`colorUtils.spec.ts`), die aber mangels vitest nicht laufen.
Für Tailwind-Klassen-Farben (`bg-*-600`) wird pauschal heller Text angenommen (`text-gray-50`); nur Hex-Farben werden berechnet.

## 6a. Markdown-Editor (`pages/document.vue`)

- Seite im `default`-Layout, Vollhöhe (`h-screen`, Panes mit `min-h-0`/`overflow-y-auto`). Liest die Datei mit `readTextFile`, Fehler oder fehlende Query-Parameter → Fehlermeldung mit Zurück-Button.
- `components/document/MarkdownEditor.vue`: CodeMirror 6 (einzelne `@codemirror/*`-Pakete, nicht das Meta-Paket), `v-model` + `lintCount`-Event; Theme über die CSS-Variablen aus `layouts/default.vue` (transparenter Hintergrund, Container trägt `bg-elevation-1`).
- `components/document/MarkdownPreview.vue`: `markdown-it` mit `html: false` per `v-html`; Link-Klicks werden abgefangen, `http(s)` über `openUrl`.
- `utils/markdownLint.ts`: `markdownlint/sync` (Browser-Build über die `browser`-Condition) als CodeMirror-`LintSource`; Regeln Default minus MD013/MD033/MD034/MD041.
- Speichern: Autosave 1 s nach der letzten Änderung, `Strg+S`, Flush in `onBeforeRouteLeave`; Dateien mit CRLF werden mit CRLF zurückgeschrieben (CodeMirror arbeitet intern mit `\n`).
- Versionshistorie (Spec: `docs/specs/document-history.md`): `utils/documentHistory.ts` (reine Helfer: Key = FNV-1a des normalisierten Pfads, Snapshot-Dateinamen, Konstanten) und `composables/useDocumentHistory.ts` (fs-Zugriffe, Fehler nur geloggt). Ablage im App-Datenordner (`%APPDATA%\tech.trobonox.kanri\document-history\<key>\<zeitstempel>.md`), höchstens 20 je Dokument. `flushSave` sichert den Plattenstand vor dem Schreiben (erste Speicherung der Sitzung, danach alle 10 min); Dropdown „Verlauf" für manuelles Sichern und Wiederherstellen. `Dropdown.vue` reicht dafür optional `update:open` durch. Escape schließt ein offenes radix-Menü, ohne das Event als behandelt zu markieren; die Seite prüft deshalb den Öffnungszustand. Automatische Bereinigung (`runScheduledDocumentHistoryCleanup`, aufgerufen in `layouts/default.vue` nach `boards.init()`): höchstens einmal je 24 h werden verwaiste Historien (Key zu keinem Dokumentpfad eines Boards) und Snapshots älter als 30 Tage gelöscht; Zeitstempel des letzten Laufs in `settings.documentHistoryLastCleanup`.
- `.bg-accent-checked` (Switch-Farbe) ist in `pages/settings.vue` definiert und nur mit deren CSS-Chunk geladen; die Editor-Seite definiert die Regel deshalb selbst.

## 6b. Volltextsuche (`pages/search.vue`)

- Spec: `docs/specs/full-text-search.md`. Aufruf über den Sidebar-Eintrag (Lupe) oder `Strg+Umschalt+F`; das Kürzel hängt am `keydown`-Listener in `components/Sidebar.vue` (dort liegt auch `F1`), ignoriert Events aus Eingabefeldern und `contenteditable`. Ein zentrales Shortcut-System gibt es nicht; Board-Shortcuts sind seitenlokal in `[id].vue`.
- `utils/search.ts` (rein): `buildSearchIndex(boards, documentTexts)` baut je Karte Felder (Titel, Beschreibung via `stripHtml`, Aufgaben, Tags, Links, Dokument-Dateinamen, Dokumentinhalte), `searchIndex(index, parseQuery(q))` liefert nach Board gruppierte Treffer (UND über alle Felder einer Karte, ein Treffer je Karte), Ausschnitte als Segmente `{ text, match }`. Die Seite rendert die Segmente per Textinterpolation mit `<mark>`, kein `v-html`.
- `composables/useSearch.ts`: modulweiter Cache der Dokumentinhalte (Schlüssel `normalizeDocumentPath`), einmal je Sitzung per `readTextFile` gefüllt, Lesefehler werden übersprungen; `resetDocumentTexts` für „Neu einlesen", `updateCachedDocumentText` wird vom Editor nach dem Speichern aufgerufen.
- Der Index wird bei jedem Suchlauf (200 ms entprellt) neu aus dem Boards-Store gebaut.
- Ergebnis-Klick → `/kanban/<boardId>?card=<cardId>`; `[id].vue` öffnet in `openCardFromQuery` nach dem Laden den Karten-Dialog und entfernt den Parameter per `router.replace`. Dieser Query-Parameter ist der Einstiegspunkt für jede künftige „Karte direkt öffnen"-Navigation.

## 6c. Archiv (`pages/kanban/archive/[id].vue`)

- Spec: `docs/specs/card-archive.md`. Route `/kanban/:id/archive` über `definePageMeta({ path })`: eine Datei `pages/kanban/[id]/archive.vue` würde `[id].vue` zur Elternroute machen (bräuchte `<NuxtPage>`). Wer weitere Unterseiten eines Boards braucht, folgt diesem Muster.
- Liste aus `board.archivedCards`, sortiert und gefiltert über die reinen Helfer in `utils/cardArchive.ts` (`sortArchivedCards`, `archivedCardMatches` mit `stripHtml` aus `utils/search.ts`, `resolveRestoreColumn`); Wiederherstellen/Löschen über `useBoard`, Löschen mit `ModalConfirmation` + `useConfirmDialog`.
- Automatik: `runScheduledCardArchive` (`composables/useCardArchive.ts`) in `layouts/default.vue` nach `boards.init()`, ohne `await`, höchstens einmal je 24 h (`CARD_ARCHIVE_INTERVAL_MS`), Muster wie `runScheduledDocumentHistoryCleanup`. Seit dem Reminder-Feature ruft die Minuten-Schleife des Layouts die Funktion zusätzlich jede Minute auf; die eigene Intervallprüfung lässt sie trotzdem nur einmal je 24 h laufen, jetzt auch ohne Neustart.
- Die Volltextsuche indexiert archivierte Karten (`archived`-Flag an Index-Eintrag und Treffer, Badge „Archiv", Klick → Archiv-Seite); die Dokument-Historie zählt Dokumente archivierter Karten als referenziert.

## 6d. Reminder und Tagesansicht (`pages/today.vue`)

- Spec: `docs/specs/reminders.md`. `utils/reminders.ts` (rein): Tagesrechnung in lokaler Zeit (`startOfLocalDay`, `addDays`, `dayDifference`), `dueStage(card, now, defaultLeadTime)` → `overdue`/`due`/`lead`/`null`, `isReminderPending` (`lead`/`due` einmal, `overdue` einmal je Kalendertag), `remindersDue`, `collectDueCards`/`groupDueCards` für die Tagesansicht, `countAttentionCards` für das Badge, `postponeDueDate` (überfällige Karten ab heute). Berücksichtigt nur offene Karten mit `id` und gültigem Datum in `columns` (keine Trennkarten, kein Archiv).
- `composables/useReminders.ts`: `useReminders()` muss im Setup laufen (`useI18n`) und liefert `runReminderCheck`; Berechtigung (`@tauri-apps/plugin-notification`) beim ersten Check, ohne Berechtigung wird nichts gesendet und nichts vermerkt, Fehler werden nur geloggt. Die modulweite Uhr `useReminderClock()` (jede Minute auf „jetzt" gesetzt) treibt `useReminderBadgeCount()` und die Tagesansicht über Mitternacht; `consumeFirstStartPageVisit()` ist das Modul-Flag der Startseiten-Umleitung.
- `layouts/default.vue`: nach `boards.init()` sofort `runReminderCheck()`, dann `setInterval` alle 60 s mit `runReminderCheck()` und `runScheduledCardArchive()`; `clearInterval` in `onBeforeUnmount`.
- Sidebar: Eintrag `/today` (`CalendarDaysIcon`) mit rotem Badge (überfällig + heute fällig). `pages/index.vue` leitet beim ersten Besuch der Sitzung auf `/today` um, wenn `settings.startPage === "today"`.
- Tagesansicht: Abschnitte Überfällig/Heute/Nächste 7 Tage/Später (einklappbar, Zustand in `todaySectionsCollapsed`), Zeile mit Link `/kanban/<boardId>?card=<cardId>`, Checkbox „Fälligkeit erledigt", Menü „+1 Tag"/„+1 Woche"/„Datum wählen…" (natives `<input type="date">` mit explizitem Übernehmen). Alle Änderungen laufen über Store-Actions.

## 6e. Tray und Schnellerfassung (`pages/capture.vue`)

- Spec: `docs/specs/tray-quick-capture.md`. Rust (`src-tauri/src/lib.rs`): Tray-Icon (Linksklick zeigt das Hauptfenster, Menü „Open"/„Quick capture"/„Quit", Texte englisch), Command `launched_by_autostart` (Autostart-Eintrag übergibt `--autostart`), Exit der App beim Zerstören des Hauptfensters (sonst hielte das versteckte Capture-Fenster den Prozess am Leben), Window-State-Denylist für `capture`. Tray-Aktionen, die Frontend-Logik brauchen, laufen als Events an das Hauptfenster (`quick-capture:open`, `app:quit-requested`).
- **Fenster-Lebenszyklus** (`composables/useWindowLifecycle.ts`): Das Hauptfenster startet unsichtbar (`tauri.conf.json` `visible: false`); `layouts/default.vue` zeigt es nach dem Laden der Einstellungen (`showMainWindowOnStartup`, bleibt bei `startMinimized` + Autostart verborgen). Es gibt genau **einen** Close-Handler (`setupMainWindowLifecycle`): Seiten, die vor dem Schließen etwas erledigen müssen, registrieren `onBeforeWindowClose(fn)` statt eines eigenen `onCloseRequested` (siehe §9); danach wird bei `minimizeToTray` versteckt, sonst geschlossen.
- **Schnellerfassung**: zweites WebView-Fenster `capture` (Route `/capture`, `layouts/capture.vue`), zur Laufzeit aus dem Hauptfenster angelegt und danach nur gezeigt/versteckt (`openQuickCapture` in `composables/useQuickCapture.ts`, positioniert auf dem Monitor des Mauszeigers). Es ist eine eigene Nuxt-/Pinia-Instanz und greift nie auf Stores zu: Zielliste, Inbox, Sprache und Theme-Farben bekommt es per Tauri-Event vom Hauptfenster, neue Karten legt das Hauptfenster an (`useQuickCaptureHost` im Layout, `createCard(…, addToTop = true)`). Theme-Klassen aus `layouts/default.vue` gibt es dort nicht; `layouts/capture.vue` definiert die benötigten selbst. Reine Logik (Kürzel-Validierung, Titel/Beschreibung, Inbox, Platzierung) in `utils/quickCapture.ts`.
- Globales Tastenkürzel (`tauri-plugin-global-shortcut` 2.3.2): registriert im Layout nach `boards.init()`, bei Änderung von `settings.quickCaptureShortcut` neu; Fehlschlag setzt `settings.quickCaptureShortcutError` (Hinweis auf der Settings-Seite).

## 6f. Lokale API (REST + MCP)

- Spec: `docs/specs/local-api.md`. Zweck: externe Werkzeuge (Claude-Skills, Claude Code über MCP) lesen und legen Karten an, während Kanri läuft, statt `.kanri.dat` zu schreiben (das überschriebe der Auto-Save).
- Rust (`src-tauri/src/local_api.rs`): `tiny_http` auf `127.0.0.1:<port>`, prüft `Host` (DNS-Rebinding), lehnt Anfragen mit `Origin` ab, verlangt `Authorization: Bearer <token>`, Body ≤ 1 MiB. Jede Anfrage geht als Event `local-api:request` (`{id, method, path, query, body}`) an das Hauptfenster; das Frontend antwortet per Command `local_api_respond(id, status, body)`, sonst nach 15 s 503. Commands `local_api_start`/`local_api_stop` (nur Hauptfenster). Solange der Server läuft, liegt `local-api.json` (URL, Port, Token, PID) im App-Datenordner; `exit_app` räumt sie weg.
- Frontend: `utils/localApi.ts` (rein: Lookups über id/Titel, `summarizeCard`, REST-Routen `/api/v1/...`, MCP-JSON-RPC unter `/mcp` mit `MCP_TOOLS`), `composables/useLocalApi.ts` (`createLocalApiOperations` über Store-Actions, `useLocalApiHost` im Layout nach `boards.init()`, reagiert auf Änderungen an Aktivierung/Port/Token). REST und MCP teilen dieselben Operationen; neue Operation = Eintrag in `OperationName`, Route in `ROUTES`, Tool in `MCP_TOOLS`, Funktion in `createLocalApiOperations`.
- Settings-Seite: Abschnitt „Lokale API" (Schalter, Status, Port, Token, `claude mcp add`-Befehl).

## 7. Startseite, Import/Export, Settings

- `pages/index.vue`: optionale Umleitung auf die Tagesansicht beim ersten Besuch (`startPage`), Board-Liste mit `KanbanBoardPreview` (Mini-Rendering der Spalten/Karten inkl. `card.color`), Sortierung (`utils/sorting.ts`), NewBoard-Modal (`utils/exampleData.ts`), Pins.
- `pages/import.vue`: Import von Kanri-Vollexport, einzelnem Board, KanbanElectron und Trello, jeweils via zod-Schema; Export eines Boards in `[id].vue` (`exportBoardToJson`, `JSON.stringify(board)`).
- `pages/settings.vue`: Theme-Wahl (`CustomThemeEditor` mit `HexColorInput` + `<input type="color">`), Sprache, Verhalten, Standardordner für Markdown-Dokumente, Archivierungsfrist (Zahlenfeld, Übernahme bei `change`), Reminder-Vorlauf und Startseite (native `<select>`).
- **Capabilities** (`src-tauri/capabilities/main.json`): für Dokumente zusätzlich `fs:allow-exists`, `opener:allow-open-path` (Scope `**/*.md`, `**/*.markdown`) und `http(s)://**` bei `opener:allow-open-url`; Karten-Links (`http`, `https`, `mailto`) deckt bereits `opener:default` ab (`allow-default-urls`, Glob-Scope, `*` matcht auch `/`); für die Versionshistorie `fs:allow-appdata-read/write/meta-recursive`, `fs:allow-mkdir`, `fs:allow-read-dir`, `fs:allow-remove`, `fs:allow-stat`; für Reminder `notification:default` (Plugin `tauri-plugin-notification` 2.4.0, die letzte Version für Tauri 2.11); für Tray und Schnellerfassung `core:window:allow-unminimize/set-focus/set-position/center/destroy`, `core:webview:allow-create-webview-window` und `global-shortcut:allow-register/unregister/is-registered/unregister-all` (Fenster-Befehle werden gegen die Capability des aufrufenden Fensters geprüft). Das Capture-Fenster hat eine eigene, schmale Capability `src-tauri/capabilities/capture.json` (ohne Store und Dateisystem). Dateizugriff auf per Dialog gewählte Pfade kommt über den Dialog-Scope, `tauri-plugin-persisted-scope` hält ihn über Neustarts.

## 8. Toolchain & Qualitätssicherung

- pnpm via `corepack pnpm …` (pnpm nicht global). `nuxi prepare` erzeugt `.nuxt/` (nötig für ESLint-Config und Typen).
- `pnpm lint` (eslint + tailwind-Plugin; **läuft mit `--fix`** und ändert dabei viele fremde Dateien, zum Prüfen `npx eslint <dateien>` verwenden), `pnpm generate` (statischer Build nach `.output/public`, den Tauri bündelt), `pnpm tauri dev` für die Desktop-App (Rust-Toolchain vorhanden).
- Keine lauffähige Testsuite (vitest fehlt in devDependencies). Manuelles Testen der CRUD-Kernfunktionen ist laut CONTRIBUTING Pflicht.
- Lizenz-/REUSE-Regeln: siehe `CLAUDE.md`.

## 9. Bekannte Fallstricke

- `Column.vue`/`Card.vue` kopieren Props in lokale Refs; direkte Mutation von Props vermeiden, Änderungen immer über Store-Actions.
- Arrays an Karten (`tasks`, `tags`, `documents`, `links`) sowie `column.cards` und `board.archivedCards` beim Archivieren/Wiederherstellen in Store-Actions in place mutieren (`push`, `splice`), nicht durch eine gefilterte Kopie ersetzen: Kachel und Karten-Dialog halten das ursprüngliche Array in lokalen Refs, eine neue Array-Instanz erreicht sie erst beim nächsten Öffnen (Bug beim Entfernen von Dokumenten, behoben 2026-11-03).
- Tailwind-Klassen dynamisch zusammenzusetzen (`"bg-" + name`) funktioniert nicht (JIT). Vollständige Klassennamen verwenden.
- `Card.id` kann in Altdaten fehlen → Vergleiche über `id` defensiv halten.
- Auto-Save ist deep-reaktiv: große Arrays ersetzen ist ok, aber Mutationen außerhalb des Stores (z. B. direkt am `props.card`) werden ebenfalls persistiert, nur ohne `lastEdited`.
- Zoom-Level (-1..2) beeinflusst fast jede Klasse in Column/Card; neue UI-Elemente in Spalte/Karte sollten ein `computed` für die Größe bekommen.
- `getCurrentWindow().onCloseRequested` nicht in Seiten verwenden: `@tauri-apps/api` zerstört das Fenster nach jedem Listener, der sein eigenes Event nicht verhindert, ein zweiter Listener würde also „Schließen in den Tray" aushebeln. Stattdessen `onBeforeWindowClose` (`composables/useWindowLifecycle.ts`).
- Das Hauptfenster ist beim Start unsichtbar und wird erst vom Layout gezeigt; eine Seite mit eigenem Layout im Hauptfenster müsste `showMainWindowOnStartup` ebenfalls aufrufen.
- Die Upstream-CONTRIBUTING lehnt KI-generierte Beiträge ab; Änderungen in diesem Fork sind nicht für Upstream-PRs gedacht.
