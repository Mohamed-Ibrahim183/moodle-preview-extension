## Learned User Preferences

- When switching students with Auto Preview, only fetch and show the new student's submission—never briefly re-download or flash the previous student's file.
- Prefer broad in-panel preview coverage (images, PDF, DOCX, CSV/Excel, text/code) over manually downloading submissions.
- Care about preview speed; show a loading state with progress while a submission downloads.
- Keep the Auto Preview control beside the Dark theme control in the side panel toolbar.
- Want dark/light theme and fullscreen viewing for submission previews while grading.
- On View all submissions, want a side-panel roster (avatar, id, name), prefetch, and numeric grading via Moodle quickgrading Save—not grading only in Moodle’s table UI.
- Want side-panel feedback comments saved into Moodle’s Feedback comments (quickgrading) on Save, not local-only scratch notes.
- Want Full + Next (max grade, save, advance) and, in bulk local mode, Save locally that also advances—and the next student’s submission must actually load, not stall on the previous one.
- Support dual grading modes: one-by-one Save to Moodle, or bulk local (Save locally → pending map → Send N to Moodle in one quickgrading submit), with mode remembered per cmid; default for new/unset cmids is bulk local.
- When the last student on the page is graded/advanced past, show a no-more-submissions empty state instead of leaving the last graded file open.
- Prefetch must download all files for each ahead student before marking that student Cached; optional Show file metadata toggle for richer size/kind/content-type details.
- After saving a grade from the panel, expect to return to the grading table automatically—do not leave the Moodle “Continue” confirmation page in the way.
- For one-line http(s) URL text submissions, want in-preview link actions (copy / open) rather than raw text only.
- Want Options presets for reusable grade + feedback comment pairs (named, e.g. “AI Generated” with comment and 0%).

## Learned Workspace Facts

- This repo is Moodle Submission Preview: a Chrome Manifest V3 side-panel extension for previewing Moodle assignment files locally while grading.
- Stack is TypeScript + Vite + `@crxjs/vite-plugin`; load unpacked from `dist` after `npm run build`, then reload on `chrome://extensions` after code changes.
- Moodle host is configured in Options via optional host permissions; content scripts no-op unless the page origin matches that host.
- Auto Preview must handle Moodle updating `userid` in the URL before the submission file links in the DOM swap.
- Previews render in-session locally (no third-party upload); PDF uses PDF.js in the side panel rather than unreliable `<embed>` PDF viewing.
- HEIC/HEIF (by extension, MIME, or `ftyp` sniff—AVIF excluded) stays kind `image` but is decoded to JPEG in `src/preview/heic.worker.ts` using the eval-free wasm2js libheif from `heic-to` (aliased as `libheif-csp` in `vite.config.ts`; heic-to's own builds spawn blob: workers that the extension CSP blocks).
- Supported preview kinds include images, PDF, DOCX, PPTX/PPTM/PPSX (visual slideshow via `@meshesha/pptxjs`, focused keyboard so Alt+←/→ roster nav still works; text/image fallback), Scratch `.sb3` projects (TurboWarp Scaffolding stage in an MV3 sandbox page + local project.json inspector; no upload), video (mp4/webm/mov), audio (mp3/wav/m4a), ZIP/RAR archives (file tree), CSV/TSV, XLSX/XLS, Jupyter `.ipynb` notebooks, and a broad set of text/code files. Legacy `.doc`/`.ppt` stay unsupported.
- Side panel supports a multi-file strip, optional dual pane, Moodle-backed feedback comments (with local draft cache), sibling prefetch, multi-Moodle host profiles, student header with next/prev (`Alt+←` / `Alt+→`), per-file reviewed checkmarks, and link-submission actions for single-line http(s) text.
- On `action=grading` (View all submissions), the extension scrapes the current table page into a roster, prefetches all submission files for the next `prefetchWindow` students (default 5; Cached only when every file for that student is ready), and saves grades/comments by writing `quickgrade_<userid>` and `quickgrade_comments_<userid>` then clicking Moodle’s quickgrading Save.
- Bulk local mode stores pending grades in `chrome.storage.local` (`pendingGrades`, keyed origin::cmid::userid) until Send applies all on-page items via `SAVE_QUICK_GRADES_BULK`.
- Online text submissions are detected from `.summary_/full_assignsubmission_onlinetext_<sid>` boxes and fetched from `view.php?action=viewpluginassignsubmission&plugin=onlinetext&sid=…` (preview kind `onlinetext`, allowlist-sanitized in `src/preview/onlinetext.ts`).
- Group filter: members per group are fetched via `action=grading&group=<id>` (this changes Moodle's session active group, so the original group is always restored), cached in `chrome.storage.local`; quickgrading saves pin a hidden `group` input so Moodle processes the on-page rows. Content scripts cannot use `chrome.storage.session` (default access level), so content-side stashes use `storage.local`.
- Options export/import writes a versioned JSON (`format: moodle-submission-preview-config`) with settings, presets, grader name (`{name}` placeholder in preset comments), Moodle profiles and grading modes—never student data.
- After quickgrading Save, Moodle may land on `action=quickgradingresult`; the extension auto-clicks Continue and restores the selected roster student, and must never treat the grading table itself as that result page (that caused an infinite reload loop).
