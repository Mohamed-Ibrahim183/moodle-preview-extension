# Moodle Submission Preview

Chrome extension that opens a **side panel** while you grade Moodle assignments so you can preview student files without downloading them.

Supported:

- Images (PNG, JPEG, GIF, WebP, …) with zoom / fit / fullscreen
- PDF (rendered with PDF.js in the side panel)
- Word `.docx`
- CSV / TSV (table preview)
- Excel `.xlsx` / `.xls` (first sheet, first ~200 rows)
- Text / code files (`.txt`, `.md`, `.json`, `.py`, …)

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
5. Enter your Moodle site URL (example: `https://e-learning.msa.edu.eg`)
6. **Save and grant access**
7. Reload any open Moodle grading tabs

## Usage

- Click **Preview** next to a submission file, or enable **Auto Preview** in Options
- Keep the side panel open while grading for Auto Preview (Chrome only opens the panel from a click)
- Toolbar: zoom, fit, fullscreen (`F`), open original Moodle link
- Images: `Ctrl` + scroll to zoom, `+` / `-` / `0` keys
- Theme: Light / Dark / Auto from the side panel or Options

## Performance

- Side panel loads PDF/Word/Excel engines **only when needed** (image/text open stays light)
- Background fetch is keyed by file URL, reused across claims, and **aborted** when you switch students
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

- Optional host permission for the Moodle origin you configure
- 25 MB preview size cap
- Local rendering only
