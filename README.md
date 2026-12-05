# Moodle Submission Preview

Chrome extension that opens a **side panel** while you grade Moodle assignments so you can preview student files without downloading them.

Supported:

- Images (PNG, JPEG, GIF, WebP, …) with zoom / fit / fullscreen
- PDF (PDF.js): lazy pages, page jump, rotate, find-in-document
- Word `.docx` (selectable + copy)
- PowerPoint `.pptx` (slide navigator, text + images)
- CSV / TSV (table preview)
- Excel `.xlsx` / `.xls` (sheet tabs, first ~500 rows)
- ZIP / RAR archives (expandable file tree → open any supported member)
- Text / code files with optional syntax highlighting

Also included:

- Multi-file strip + keyboard next/prev (`←`/`→` or `[`/`]`)
- Auto Preview with smarter ranking + per-assignment preferences
- Prefetch of sibling submission files
- Optional dual pane (Alt-click / right-click a file chip)
- Local scratch notes per student (never written to Moodle)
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
- Toolbar: zoom, fit, fullscreen (`F`), open original Moodle link
- Images: `Ctrl` + scroll to zoom, `+` / `-` / `0` keys
- Theme: Light / Dark / Auto from the side panel or Options

## Performance

- Side panel loads PDF/Word/Excel/ZIP/PPTX engines **only when needed**
- Background fetch is keyed by file URL, reused across claims, and **aborted** when you switch students
- Sibling prefetch (optional) warms nearby files without flashing the previous student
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
- Scratch notes stay in `chrome.storage.local` on your machine
