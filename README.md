# Moodle Submission Preview

Chrome extension that opens a **side panel** while you grade Moodle assignments so you can preview student files without downloading them.

Supported in v1:

- Images (PNG, JPEG, GIF, WebP, …)
- PDF
- CSV / TSV (table preview)
- Excel `.xlsx` (first sheet, first ~200 rows, plain table)

Files are fetched with your Moodle session cookies and rendered **locally in the browser**. Nothing is uploaded to a third-party server.

## Setup (load unpacked)

1. Install dependencies and build:

```bash
npm install
npm run build
```

2. Open Chrome → `chrome://extensions`
3. Enable **Developer mode**
4. Click **Load unpacked** and select the `dist` folder from this project
5. Open the extension **Options** page
6. Enter your Moodle site URL (for example `https://moodle.youruniversity.edu`)
7. Click **Save and grant access** and approve the permission prompt
8. Reload any open Moodle grading tabs so Preview buttons appear

## Usage

1. Open a Moodle assignment grading page on the configured host
2. Click **Preview** next to a submission file link
3. Review the file in the Chrome side panel

You can also click the extension icon to open the side panel.

If Preview buttons are missing after saving Options, refresh the Moodle page.

## Development

```bash
npm run dev
```

Load the development output folder Chrome prints / the `dist` folder after build (CRXJS writes an MV3 extension there). After code changes, click **Reload** on `chrome://extensions`.

```bash
npm test
npm run build
```

## Privacy

- Only the Moodle origin you configure is requested via optional host permissions
- Preview bytes never leave your browser except the Moodle request itself
- Maximum preview size: **25 MB**

## Out of scope (v1)

- DOCX rich preview
- ZIP unpack / nested preview
- Annotations or auto-grading
- Firefox
