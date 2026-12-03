# CarryContext

A Chrome extension that exports AI chats from **ChatGPT, Claude and Gemini** with everything in them: messages, your uploads, AI images, video, audio, artifacts and canvases, generated files and sources. You pick the formats: **PDF, Markdown, TXT, JSON, CSV, HTML**.

Every export ZIP includes a backup (`_archive/`), so you can rebuild any format later, even if the original chat is gone. Everything runs in your browser. There are no servers and no analytics.

See [PRD.md](PRD.md) for the product spec (v1 is built; v2, project export, is next).

## Install (about 1 minute, no coding needed)

1. **Download** [`CarryContext-v0.1.0.zip`](https://github.com/tejas28599-ship-it/CarryContext/releases/latest/download/CarryContext-v0.1.0.zip) from the [latest release](https://github.com/tejas28599-ship-it/CarryContext/releases/latest).
2. **Unzip it.** You get a folder called `CarryContext`. Keep it somewhere safe (not in Downloads if you clear that folder): Chrome loads the extension from it.
3. In Chrome, go to **`chrome://extensions`** (type it in the address bar).
4. Turn on **Developer mode** (switch in the top right).
5. Click **Load unpacked** and choose the `CarryContext` folder (the one with `manifest.json` inside).
6. **Pin it:** click the puzzle-piece icon in Chrome's toolbar, then the pin next to CarryContext.
7. Open or reload a chat on chatgpt.com, claude.ai or gemini.google.com. The CarryContext button appears at the bottom right.

Works in Chrome and other Chromium browsers (Edge, Brave, Arc).

**Updating:** download the newest ZIP, replace the old folder with the new one, then click the reload icon on the CarryContext card at `chrome://extensions`.

## Build from source (for developers)

```bash
npm install
npm run build
```

Then follow steps 3 to 5 above, choosing the `dist/` folder.

If you rebuild, click the reload icon on the CarryContext card, then reload any open chat tabs.

## Use

1. Open a chat on chatgpt.com, claude.ai or gemini.google.com.
2. Click the small CarryContext button (bottom right of the page), or the toolbar icon.
3. Choose formats and what to include (everything is ticked by default; use **Clear all** / **Select all**), and whose messages: **All**, **Only mine** or **Only the AI's**. Then click **Export**.

You get a single file if you choose one text format and no assets. Otherwise you get a ZIP:

```
<chat-title>_<platform>_<date>/
├── README.txt
├── <name>.pdf / .md / .txt / .json / .csv / .html
├── assets/
│   ├── images/  videos/  audio/  files/
│   └── artifacts/        ← each artifact as a double-clickable .html + its source
│       └── _lib/         ← React / Tailwind / Mermaid, so artifacts run offline
└── _archive/             ← backup: conversation.json, raw platform data, checksums
```

**Rebuild:** toolbar icon → *Rebuild from an export*. Drop in a ZIP to verify its checksums and regenerate any format.

## Develop

```bash
npm run dev        # rebuild on change
npm test           # 35 tests: adapters, all formats, PDF, archive, rebuild, filters
npm run typecheck
```

Tests write sample exports to `test-output/` so you can open them by hand.

```
src/
  adapters/    one per platform → canonical model (chatgpt.ts, claude.ts, gemini.ts)
  core/        model, settings, filtering, asset naming, downloads, export pipeline, rebuild
  render/      markdown, text, data (json/csv), html, pdf, artifact viewers, readme
  content/     the in-page export panel
  engine.ts    heavy parts (PDF, ZIP), loaded on demand
  background.ts  fetches files from the platforms' file servers
  popup/ rebuild/
```

## Status and known limits

**Tested:** the export pipeline, all six formats, the PDF (cover, contents, page numbers, appendix), artifact viewers running offline (React and Mermaid checked in a browser), the backup with byte-for-byte rebuilds, and the panel UI. The tests use realistic sample data for each platform.

**Not yet tested on the live sites.** Each adapter reads data the site loads for itself:
- **ChatGPT:** `/backend-api/conversation/<id>` plus file download endpoints
- **Claude:** `/api/organizations/<org>/chat_conversations/<id>`
- **Gemini:** the rendered page (DOM). Selectors are grouped in `SEL` in `src/adapters/gemini.ts`

These are private, undocumented APIs and pages, and they change without notice. The first thing to do is export a few real chats on each site and fix whatever differs.

Other limits:
- Gemini Canvas content and uploaded documents can't be captured yet. They're listed as unavailable.
- Uploads: CarryContext tries the original file first. If Claude only kept the text, it saves `<name>.extracted.txt` and labels it in every format. On Claude, the "original file" download address (`/api/<org>/files/<id>/contents`) is a best guess and needs checking on real chats. If it's wrong, you'll get the labelled text instead, never a missing file.
- React artifacts that import libraries other than React or `lucide-react` (e.g. `recharts`) show their source code instead of running.
- The PDF drops emoji. The bundled fonts cover Latin, Greek and Cyrillic, but not CJK yet.
