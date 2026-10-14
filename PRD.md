# PRD: AI Chat Exporter with Full Assets

**Name:** TBD, built around the idea of *carrying context* (shortlist in §17)
**Pricing:** Free (no paid tier for now)
**Scope of this doc:** v1 (single chat) and v2 (whole project). v3 (Claude Code) is listed under Future.
**Date:** 2026-10-14
**Status:** Draft v2

---

## 1. Summary

A browser extension that exports AI conversations from **ChatGPT, Claude and Gemini** **without losing anything**: every message, plus every asset the user uploaded or the AI produced (images, audio, video, GIFs, artifacts, canvases, generated files).

The user chooses the output formats (**PDF, Markdown, TXT, JSON, CSV, HTML**) and what content to include. When a chat has assets, they always go in an `assets/` folder the user can browse, and every artifact is also saved as an `.html` file that opens in any browser. Every export also contains a **complete backup archive**, so the same output can be regenerated identically later, even after the original chat is deleted or its asset links expire.

- **v1:** export one chat
- **v2:** export a whole project (many chats, plus the project's files and instructions) as a ZIP

## 2. Problem

- Native exports are poor. ChatGPT and Claude only offer a full-account data dump, sent by email. Neither has a "save this one chat properly" button.
- Third-party exporters handle text well but **lose assets**: images break, artifacts and canvases flatten into text, generated files and videos go missing.
- Asset links in AI chats often **expire** (temporary signed links), so a saved page or copied link stops working later.
- Projects (ChatGPT Projects, Claude Projects) hold many related chats plus files, and there's no clean way to export one as a unit.

## 3. Positioning

> **The exporter that doesn't lose anything.** Every message and every file, from any AI chat, in the format you want, with a backup you can rebuild from.

## 4. Target users

| User | Why they export |
|---|---|
| Students and researchers | Save study sessions and research with the charts, images and sources intact |
| Professionals and consultants | Share AI work with a client or team, or keep records |
| Creators and designers | Keep generated images, videos and artifacts together with the prompts that made them |
| Anyone switching tools | Back up their chats before leaving a platform or a subscription |

## 5. Goals and non-goals

**Goals**
- 100% asset fidelity: every asset the platform still serves is downloaded and included
- The user picks formats and content, with sensible defaults
- Exports can be rebuilt: any format can be regenerated from the backup archive and comes out the same
- 100% local: no servers, no accounts, no analytics

**Non-goals (v1/v2)**
- Claude Code or other local tools (v3, later)
- Importing or continuing a chat on another platform
- Cloud sync, sharing links, or a hosted library
- Other assistants (Perplexity, Grok, DeepSeek, Copilot): later
- Firefox and Safari: later (Chrome, Edge, Brave and Arc first)

---

## 6. v1: Export a single chat

### 6.1 User flow

1. The user opens any chat on chatgpt.com, claude.ai or gemini.google.com.
2. They click the extension icon, or the **Export** button it adds to the chat page.
3. An export panel opens:

```
┌─ Export this chat ───────────────────────────────┐
│ "Logo ideas for a coffee brand" · ChatGPT · 48 msgs │
│                                                   │
│ Formats (select any)                              │
│ [x] PDF  [x] Markdown  [ ] TXT  [ ] JSON  [ ] CSV │
│ [ ] HTML (view artifacts & video inline)          │
│                                                   │
│ Include                              Clear all    │
│ [x] Messages                                      │
│ [x] My uploads (images, files)                    │
│ [x] AI images      [x] AI video      [x] AI audio │
│ [x] Artifacts / Canvas   [x] Generated files      │
│ [x] Sources & citations  [x] Reasoning / thinking │
│ [x] Tool steps (code runs, searches)              │
│                                                   │
│ Messages: (All) (Only mine) (Only ChatGPT's)      │
│                                                   │
│ Found: 12 images · 1 video · 2 artifacts          │
│                                  [ Export ]       │
└───────────────────────────────────────────────────┘
```

4. A progress bar shows "Downloading assets 7/15…" and then "Building PDF…".
5. The browser downloads the result:
   - **A single file** if exactly one format is chosen and no assets are included
   - **A ZIP** otherwise (the common case)

Settings are remembered between exports, except the message filter, which resets to All each time. Exports always cover the whole chat (there is no message-range picker).

**Defaults and controls**
- Everything under *Include* is ticked by default. One link toggles between **Select all** and **Clear all**. If nothing is ticked, Export is disabled.
- **Messages** filter: *All* (default), *Only mine*, or *Only <assistant>'s*, named after the platform.

**Attachments rule.** For every upload, try to get the **original file** first. If only a preview exists, use it and say so. If there's no file but the platform kept its text, include the **full extracted text**, saved as `<name>.extracted.txt`, with a note in every format and the README. If neither exists, list the file as unavailable with the reason. A file is never dropped without saying so.

### 6.2 Output formats

| Format | Contents | How assets appear |
|---|---|---|
| **PDF** | Paginated document with a cover page (§6.3): speaker labels, timestamps, headings, tables, code blocks, math | Images embedded. Video, audio and artifacts show a thumbnail or icon plus the file name in `assets/` |
| **Markdown** | Full chat in GitHub-flavored Markdown | Images `![](assets/…)` shown inline; other assets as relative links |
| **TXT** | Plain text, one block per message | Placeholders such as `[image: assets/images/img-003.png]` |
| **JSON** | Full structured data (the canonical model, §8) | Asset entries with file path, type, size and checksum |
| **CSV** | One row per message: `index, role, timestamp, text, asset_files, model` | Asset file names in the `asset_files` column |
| **HTML** | One self-contained, offline page that looks like the chat, in light or dark mode | Images, video and audio play inline; artifacts open inline (in a sandboxed frame) or as their own page |

### 6.3 PDF layout

- **Cover page:** chat title; platform and model; date range (first to last message); counts of messages, images, videos, audio files, artifacts and files; the chat's link; export date; and a small "Exported with <name>" footer
- **Table of contents** (for chats longer than about 10 messages): one entry per user message (its first line) with page numbers
- **Body:** A4 or Letter (chosen by the browser's locale, can be changed in settings); user and assistant turns styled differently; code blocks wrap and never get cut off at the edge
- **Every page:** a header with the chat title and a footer with "page X of Y"
- **Assets:** images placed where they appear, scaled to the page width; a block like "▶ Video: assets/videos/vid-001.mp4" with a thumbnail for media the PDF can't play
- **Appendix:** a list of all assets, plus any that couldn't be retrieved and why

### 6.4 Assets folder and artifact HTML

When the chat has assets (and they're selected), the export always includes an **`assets/` folder** sorted by type, so the user can browse it directly:

```
assets/
├── images/      ← uploads + AI-generated images
├── videos/
├── audio/
├── files/       ← PDFs, docs, spreadsheets, code outputs
└── artifacts/   ← each artifact twice:
    ├── landing-page.html      ← open in any browser to see / use it
    └── landing-page.jsx       ← original source
```

**Artifact HTML rules**
- Every artifact or canvas gets a **standalone `.html` file** that works offline when double-clicked. These files are made whether or not the HTML chat format is selected.
- **HTML and SVG artifacts:** saved as they are, wrapped in a page if needed
- **React (JSX) artifacts:** wrapped in an HTML page with React and its runtime included, so they run offline. If an artifact uses a library we can't include, the page shows the source code with a note. The original `.jsx` file is always kept.
- **Mermaid diagrams:** shown as an SVG inside the HTML file
- **Markdown documents and code canvases:** shown as a readable page with syntax highlighting
- File names come from the artifact's title (e.g. `landing-page.html`), with numbers added if two artifacts share a name

### 6.5 Content and assets

| Asset type | ChatGPT | Claude | Gemini |
|---|---|---|---|
| User uploads (images, PDFs, docs) | ✓ | ✓ | ✓ |
| AI-generated images | ✓ | (SVG/HTML via artifacts) | ✓ |
| AI-generated video | verify | n/a | ✓ (verify) |
| AI audio (voice, audio overviews) | verify | n/a | verify |
| Artifacts / Canvas | Canvas | Artifacts | Canvas |
| Generated files (code outputs, docs, charts) | ✓ | ✓ | verify |
| Sources and citations | ✓ | ✓ | ✓ |
| Reasoning / thinking | where shown | where shown | where shown |

"verify" means confirming in M0 that the platform still serves the asset in a retrievable form. Anything that can't be retrieved is **listed in the export with the reason** and never silently dropped.

**Artifacts and Canvas** are saved as real files (see §6.4), plus a rendered snapshot (PNG) for the PDF.

### 6.6 ZIP layout (v1)

```
logo-ideas-for-a-coffee-brand_chatgpt_2026-10-14.zip
├── README.txt                 ← what's inside, how to open, anything missing
├── chat.pdf                   ← selected formats
├── chat.md
├── chat.html
├── chat.csv
├── assets/                    ← only if the chat has assets (see §6.4)
│   ├── images/
│   ├── videos/
│   ├── audio/
│   ├── files/
│   └── artifacts/
└── _archive/                  ← always included (see §7)
    ├── manifest.json
    ├── conversation.json
    └── raw/
```

---

## 7. The backup archive (needed for rebuilds)

**Requirement:** every export contains enough to regenerate **the same output** later, with no access to the original chat.

- **R-1** Every ZIP export includes `_archive/`. It can't be turned off; it's what makes rebuilds possible.
- **R-2** `conversation.json` stores the full canonical model (§8): every message, block, timestamp, model name and asset reference.
- **R-3** All assets are stored as actual files (never just URLs), because platform asset links expire.
- **R-4** `manifest.json` records the schema version, extension version, platform, chat ID and URL, export time, the user's chosen settings, and a **SHA-256 checksum for every file**.
- **R-5** `raw/` keeps the original platform responses as they were captured. If a parser bug is fixed later, the export can be re-parsed from the raw data.
- **R-6 Rebuild:** the user drops an export ZIP into the extension's "Rebuild" page and picks formats or settings. The extension generates the files again from `_archive/` without contacting the platform.
- **R-7 Same output:** renderers are deterministic. The same archive and the same settings produce the same Markdown, TXT, JSON and CSV byte for byte. The PDF comes out visually the same.
- **R-8 Integrity check:** rebuild verifies the checksums and reports any missing or changed file.
- If one format is exported as a single file with no ZIP (§6.1), the user can choose **"Always include backup"** in settings to always get a ZIP.

---

## 8. Canonical data model

Each platform adapter converts its own data into one shared shape. All renderers read only this shape.

```jsonc
{
  "schemaVersion": 1,
  "platform": "chatgpt | claude | gemini",
  "chat": { "id": "...", "title": "...", "url": "...", "createdAt": "...", "updatedAt": "...", "project": null },
  "messages": [
    {
      "id": "...", "role": "user | assistant | system | tool",
      "timestamp": "...", "model": "...",
      "blocks": [
        { "type": "text", "markdown": "..." },
        { "type": "code", "language": "python", "code": "..." },
        { "type": "asset", "assetId": "img-002" },
        { "type": "artifact", "assetId": "artifact-001", "title": "Landing page", "kind": "html" },
        { "type": "citation", "title": "...", "url": "..." },
        { "type": "thinking", "markdown": "..." }
      ]
    }
  ],
  "assets": [
    { "id": "img-002", "kind": "image | video | audio | file | artifact",
      "origin": "user | ai", "fileName": "img-002-generated.png",
      "mime": "image/png", "bytes": 482113, "sha256": "...",
      "status": "ok | unavailable", "unavailableReason": null }
  ]
}
```

When a chat branches (edited messages or regenerated replies), only the **branch currently shown** is exported in v1. All branches are kept in `raw/`.

---

## 9. v2: Export a whole project

### 9.1 What "project" means per platform

| Platform | Unit | Contains |
|---|---|---|
| ChatGPT | Projects | Chats, project files, instructions |
| Claude | Projects | Chats, project knowledge files, custom instructions |
| Gemini | Gems (and their chats) | Instructions, knowledge files, chats (how chats are grouped: verify in M0) |

### 9.2 User flow

1. On a project page, the user clicks **Export project**.
2. They choose which chats to include (all by default, with a checkbox list), the formats and the content options, using the same panel as v1.
3. The extension exports each chat **one at a time, at a gentle pace** (to avoid platform rate limits), with overall progress such as "Chat 4/23 · assets 31/80".
4. Progress is **saved as it goes**. If the tab closes or the network drops, the user can resume where it stopped.
5. They get one ZIP for the whole project.

### 9.3 ZIP layout (v2)

```
coffee-brand-project_chatgpt_2026-10-14.zip
├── README.txt
├── index.csv                  ← one row per chat: title, date, msgs, folder
├── index.md                   ← table of contents linking to each chat
├── project/
│   ├── instructions.md
│   └── files/                 ← project knowledge files
├── chats/
│   ├── 01_logo-ideas/         ← same layout as a v1 export (formats + assets/)
│   ├── 02_menu-copy/
│   └── …
└── _archive/
    ├── manifest.json          ← project-level manifest + checksums
    ├── project.json
    └── chats/<chat-id>/conversation.json, raw/
```

A project ZIP can be rebuilt (R-6) just like a single chat.

### 9.4 v2 extras
- **Select many chats** outside a project (from the chat history sidebar) and export them together, with the same layout minus `project/`
- A size estimate before starting, and a warning above 1 GB

---

## 10. Functional requirements (shared)

**Platform adapters**
- **FR-1** One adapter per platform, which detects the chat or project, fetches the full data and lists its assets
- **FR-2** Read the data the platform's own web app loads while the user is signed in, falling back to reading the page (DOM) for text if that fails
- **FR-3** Adapter health check: if a platform changes and the adapter breaks, show a clear message ("ChatGPT changed something, text-only export available") instead of a broken file

**Assets**
- **FR-4** Download every asset at export time (links expire), with retries
- **FR-5** Record anything that can't be retrieved as `status: unavailable` with the reason, list it in the README and mark it in the transcripts
- **FR-6** Name files predictably and reference them with relative paths in every format

**Rendering**
- **FR-7** Renderers are pure functions of (canonical model + settings), which makes them deterministic (R-7)
- **FR-8** The PDF supports non-Latin scripts and emoji (embedded fonts), syntax-highlighted code, tables and math
- **FR-9** Every file starts with a header: title, platform, model, date, message count

**Packaging**
- **FR-10** ZIPs are built in the browser while streaming, so large exports don't crash the tab
- **FR-11** File names follow `<chat-title-slug>_<platform>_<date>`

## 11. Privacy and security

- Everything runs **locally in the browser**: no backend, no analytics, no remote code
- **Permissions:** only the three platform sites, plus `downloads` and `storage`. No "read all websites" permission
- The extension never sends data anywhere except to the platform it's reading from (to fetch your own data)
- It only reads data. It never changes or deletes anything on the platform
- A privacy policy page is needed for the Chrome Web Store listing

## 12. Technical approach

| Area | Choice |
|---|---|
| Extension | Chrome Manifest V3, TypeScript, Vite (e.g. WXT or CRXJS) |
| UI | React panel on the chat page, plus a popup and a full "Rebuild / History" page |
| ZIP | `fflate` (fast, streaming, works in the browser) |
| PDF | `pdfmake` or a similar library that builds PDFs in the browser, with embedded fonts. It must support a cover page, a table of contents with page numbers, and headers and footers (decide in M0 by testing code blocks, tables, emoji and non-Latin text) |
| HTML output | One self-contained file; assets referenced from `assets/` by relative path; artifacts shown in sandboxed iframes |
| Artifact HTML | Offline wrappers with React, Mermaid and a syntax highlighter included in the extension (no CDN at view time) |
| Markdown | Custom serializer from the canonical model (deterministic) |
| Artifact snapshots | Render in an offscreen document and capture a PNG for the PDF |
| Resumable v2 | Progress and finished chats saved in IndexedDB |

**Architecture:** `platform adapter → canonical model → asset downloader → backup archive → renderers (pdf/md/txt/json/csv) → zip`

Rebuild skips the first three steps and starts from `_archive/`.

## 13. Risks

| Risk | Mitigation |
|---|---|
| Platforms change their internal data and site layout | One adapter per platform, a health check, text-only fallback from the page, fast patch releases |
| Some assets can't be retrieved (e.g. voice audio) | Be honest in the UI and README, and never claim "everything" for asset types we can't get |
| Rate limits during v2 bulk export | Gentle pacing, backoff, resumable progress |
| Huge exports (many videos) | Streaming ZIP, size estimate, warnings |
| Hard PDF cases (math, RTL text, emoji, long code) | A test set of tricky chats used in every release |
| Chrome Web Store review | Minimal permissions, clear privacy policy, no remote code |
| Crowded market | Lead with full assets, rebuildable backups and project export, which competitors are weak at |

## 14. Success metrics

- **Fidelity:** 100% of retrievable assets included, measured on a fixed set of test chats per platform
- **Speed:** a 200-message chat with 20 images exported in under 30 seconds
- **Rebuild:** rebuilt Markdown, TXT, JSON and CSV identical to the originals byte for byte
- **Reliability:** time from a platform change breaking an adapter to a fix shipped (target: under 72 hours)
- **Adoption:** installs, weekly active exporters, store rating ≥ 4.5

## 15. Milestones

| # | Milestone | Done when |
|---|---|---|
| M0 | Research spike | For each platform: how chat and project data loads, the confirmed asset matrix (§6.5), PDF library chosen, offline React wrapper for artifacts tested |
| M1 | Core + ChatGPT text | Canonical model, ChatGPT adapter, all 5 formats for text-only chats |
| M2 | ChatGPT assets + archive | Assets downloaded, ZIP layout, `_archive/` with manifest and checksums |
| M3 | Claude adapter | Messages, uploads, artifacts, generated files |
| M4 | Gemini adapter | Messages, uploads, images, video, canvas |
| M5 | Rebuild | Drop in a ZIP, regenerate any format, integrity check |
| M6 | **v1 release** | Polish, test set passing, Chrome Web Store submission |
| M7 | v2 projects | Project export for ChatGPT and Claude, resumable, index files |
| M8 | v2 Gemini + multi-select | Gemini Gems, plus exporting several chats from history |
| M9 | **v2 release** | |

## 16. Future (not in scope)

- **v3: Claude Code.** Export sessions and the project folder (a local command-line or desktop tool; to be designed separately)
- More assistants: Perplexity, Grok, DeepSeek, Copilot
- More formats: DOCX, Notion and Obsidian export
- A paid tier (for now the product is free)
- A local library: searchable history of past exports inside the extension
- Firefox and Safari versions

## 17. Decisions and open questions

**Decided**
- Pricing: free for now
- PDF: paginated, with a proper cover page (§6.3)
- HTML: offered as an optional chat format. Artifacts always get their own `.html` files, and assets always go in an `assets/` folder (§6.4)

**Open: the name** (theme: carrying context). Check that the name is free in the Chrome Web Store and as a domain before deciding.

| Name | Feel |
|---|---|
| **Contextpack** | Says exactly what it does: your chat's context, packed |
| **CarryContext** | Take your context anywhere, to any tool or person |
| **Recontext** | Bring a past conversation back into context |
| **Contextbox** | A box that keeps all your context |
| **Handoff** | Pass your full context to someone else |
| **Ctxport** | Short and technical: context export/import |
