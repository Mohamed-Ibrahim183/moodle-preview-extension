## Learned User Preferences

- When switching students with Auto Preview, only fetch and show the new student's submission—never briefly re-download or flash the previous student's file.
- Prefer broad in-panel preview coverage (images, PDF, DOCX, CSV/Excel, text/code) over manually downloading submissions.
- Care about preview speed; show a loading state with progress while a submission downloads.
- Keep the Auto Preview control beside the Dark theme control in the side panel toolbar.
- Want dark/light theme and fullscreen viewing for submission previews while grading.

## Learned Workspace Facts

- This repo is Moodle Submission Preview: a Chrome Manifest V3 side-panel extension for previewing Moodle assignment files locally while grading.
- Stack is TypeScript + Vite + `@crxjs/vite-plugin`; load unpacked from `dist` after `npm run build`, then reload on `chrome://extensions` after code changes.
- Moodle host is configured in Options via optional host permissions; content scripts no-op unless the page origin matches that host.
- Auto Preview must handle Moodle updating `userid` in the URL before the submission file links in the DOM swap.
- Previews render in-session locally (no third-party upload); PDF uses PDF.js in the side panel rather than unreliable `<embed>` PDF viewing.
- Supported preview kinds include images, PDF, DOCX, PPTX, ZIP/RAR archives (file tree), CSV/TSV, XLSX/XLS, Jupyter `.ipynb` notebooks, and a broad set of text/code files.
- Side panel supports a multi-file strip, optional dual pane, local scratch notes, sibling prefetch, and multi-Moodle host profiles.
