import { defineManifest } from '@crxjs/vite-plugin'

export default defineManifest({
  manifest_version: 3,
  name: 'Moodle Submission Preview',
  description:
    'Preview Moodle assignment submissions (images, PDF, Word, Excel, ZIP/RAR, CSV, text) in a side panel while grading—no manual download.',
  version: '1.3.1',
  content_security_policy: {
    extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self';",
    // Scratch/TurboWarp Scaffolding needs unsafe-eval inside the sandboxed player page only.
    sandbox:
      "sandbox allow-scripts allow-forms allow-popups allow-modals; script-src 'self' 'unsafe-eval' 'wasm-unsafe-eval' blob: data:; worker-src 'self' blob: data:; child-src 'self' blob: data:;",
  },
  sandbox: {
    pages: ['sb3-player/sandbox.html'],
  },
  action: {
    default_title: 'Moodle Submission Preview',
    default_icon: {
      '16': 'icons/icon16.png',
      '32': 'icons/icon32.png',
      '48': 'icons/icon48.png',
      '128': 'icons/icon128.png',
    },
  },
  icons: {
    '16': 'icons/icon16.png',
    '32': 'icons/icon32.png',
    '48': 'icons/icon48.png',
    '128': 'icons/icon128.png',
  },
  background: {
    service_worker: 'src/background.ts',
    type: 'module',
  },
  side_panel: {
    default_path: 'src/sidepanel/index.html',
  },
  options_ui: {
    page: 'src/options/index.html',
    open_in_tab: true,
  },
  permissions: ['sidePanel', 'storage'],
  optional_host_permissions: ['http://*/*', 'https://*/*'],
  content_scripts: [
    {
      // Injected broadly; src/content/grading.ts no-ops unless the page origin
      // matches the configured Moodle host. File fetches are allowlisted separately.
      matches: ['http://*/*', 'https://*/*'],
      js: ['src/content/grading.ts'],
      run_at: 'document_idle',
    },
  ],
})
