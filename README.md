# Moodle Submission Preview

Chrome extension that opens a **side panel** while you grade Moodle assignments so you can preview student files without downloading them.

Supported:

- Images (PNG, JPEG, GIF, WebP, …) with zoom / fit / fullscreen; iPhone HEIC/HEIF photos are converted locally (libheif via [`heic-to`](https://github.com/hoppergee/heic-to), LGPL-3.0)
- Video (`.mp4`, `.webm`, `.mov`) and audio (`.mp3`, `.wav`, `.m4a`) via HTML5 players
- PDF (PDF.js): lazy pages, page jump, rotate, find-in-document
- Word `.docx` (selectable + copy)
- PowerPoint `.pptx` / `.pptm` / `.ppsx` (visual slide preview; approximate text/images fallback)
- CSV / TSV (table preview)
- Excel `.xlsx` / `.xls` (sheet tabs, first ~500 rows)
- ZIP / RAR archives (expandable file tree → open any supported member)
- Jupyter notebooks (`.ipynb`) with code cells, outputs, and images
- Text / code files (`.py`, `.ts`, `.js`, `.tsx`, `.java`, …) with syntax highlighting, line numbers, and find-in-file

Also included:

- Student name / userid in the side panel header while grading
- Multi-file strip + keyboard next/prev file (`←`/`→` or `[`/`]`)
- Next/prev student (`Alt+←` / `Alt+→` or header buttons) via Moodle’s grader controls
- Per-file “reviewed” checkmarks (local only, per student)
- Auto Preview with smarter ranking + per-assignment preferences
- Prefetch of sibling submission files
- ZIP/RAR auto-opens the best member when possible
- Optional dual pane (Alt-click / right-click a file chip)
- Feedback comments per student (saved to Moodle with the grade; local draft while switching)
- Dual grading modes: **One by one** (Save writes each grade to Moodle immediately) or **Bulk local** (Save locally, then **Send N to Moodle** in one quickgrading submit). Pending grades show on the roster; Options → Prefetch window controls how many students ahead to warm files.
- Multiple Moodle site profiles in Options

Files are fetched with your Moodle session and rendered **locally**. Nothing is uploaded to a third-party server.

## Setup (load unpacked)

```bash
npm install
npm run build
```

1. Open Chrome → `chrome://extensions`
2. Enable **Developer mode**
3. **Load unpacked** → select the `dist` folder
4. Open **Options**
5. Add your Moodle site URL (example: `https://e-learning.msa.edu.eg`)
6. **Save and grant access**
7. Reload any open Moodle grading tabs

## Usage

- Click **Preview** next to a submission file, or enable **Auto Preview**
- Keep the side panel open while grading for Auto Preview (Chrome only opens the panel from a click)
- Use the file strip or arrow keys to switch among a student's files
- `Alt+←` / `Alt+→` (or Prev/Next) to change student in Moodle
- Mark files reviewed with the ✓ on each chip (stays on your machine)
- Toolbar: zoom, fit, fullscreen (`F`), open original Moodle link
- Images: `Ctrl` + scroll to zoom, `+` / `-` / `0` keys
- Theme: Light / Dark / Auto from the side panel or Options

## Performance

- Side panel loads PDF/Word/Excel/ZIP/PPTX engines **only when needed**
- Background fetch is keyed by file URL, reused across claims, and **aborted** when you switch students
- Claim waits on the in-flight SW download with real progress (no second fetch for the same file)
- Sibling prefetch (optional) warms nearby files without flashing the previous student
- Syntax highlighting loads only the language needed for the current file
- PDF pages render **lazily** as you scroll (first page paints immediately)
- Claim path transfers raw bytes (no base64 encode/decode)

## Development

```bash
npm run dev
npm test
npm run build
```

After code changes, click **Reload** on `chrome://extensions`.

## Privacy

- Optional host permission for each Moodle origin you configure
- 25 MB preview size cap
- Local rendering only
- Feedback comment drafts and reviewed checkmarks stay in `chrome.storage.local`; comments are written to Moodle on Save when the Feedback comments column is available
