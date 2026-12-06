export function languageForExt(ext: string): string | undefined {
  switch (ext) {
    case 'js':
    case 'mjs':
    case 'cjs':
    case 'jsx':
      return 'javascript'
    case 'ts':
    case 'mts':
    case 'cts':
    case 'tsx':
      return 'typescript'
    case 'py':
    case 'pyw':
    case 'pyi':
      return 'python'
    case 'java':
      return 'java'
    case 'c':
    case 'h':
    case 'cc':
    case 'cxx':
    case 'cpp':
    case 'hh':
    case 'hpp':
    case 'hxx':
    case 'mm':
      return 'cpp'
    case 'cs':
      return 'csharp'
    case 'html':
    case 'htm':
    case 'xhtml':
    case 'xml':
    case 'xsl':
    case 'xsd':
    case 'vue':
    case 'svg':
      return 'xml'
    case 'css':
    case 'scss':
    case 'sass':
    case 'less':
      return 'css'
    case 'json':
    case 'jsonc':
    case 'json5':
      return 'json'
    case 'sql':
    case 'pgsql':
    case 'mysql':
      return 'sql'
    case 'sh':
    case 'bash':
    case 'zsh':
    case 'fish':
    case 'dockerfile':
      return 'bash'
    case 'rb':
    case 'erb':
      return 'ruby'
    case 'go':
      return 'go'
    case 'rs':
      return 'rust'
    case 'kt':
    case 'kts':
      return 'kotlin'
    case 'swift':
      return 'swift'
    case 'php':
    case 'phtml':
      return 'php'
    case 'pl':
    case 'pm':
      return 'perl'
    case 'r':
    case 'rmd':
      return 'r'
    case 'lua':
      return 'lua'
    case 'yaml':
    case 'yml':
      return 'yaml'
    case 'md':
    case 'markdown':
    case 'mdx':
      return 'markdown'
    case 'ps1':
    case 'psm1':
    case 'psd1':
      return 'powershell'
    case 'bat':
    case 'cmd':
      return 'dos'
    case 'diff':
    case 'patch':
      return 'diff'
    case 'ini':
    case 'cfg':
    case 'conf':
    case 'toml':
    case 'properties':
      return 'ini'
    default:
      return undefined
  }
}

export function languageForNotebook(language: string | undefined): string {
  const lang = (language ?? 'python').toLowerCase().trim()
  if (lang === 'python' || lang.startsWith('python')) return 'python'
  if (lang === 'typescript' || lang === 'ts') return 'typescript'
  if (lang === 'javascript' || lang === 'js') return 'javascript'
  if (lang === 'r' || lang === 'ir') return 'r'
  if (lang === 'julia') return 'python' // no julia grammar bundled; fall back
  if (lang === 'scala') return 'java'
  return languageForExt(lang) ?? 'python'
}

export const HIGHLIGHT_LANGUAGES = [
  'javascript',
  'typescript',
  'python',
  'java',
  'cpp',
  'csharp',
  'xml',
  'css',
  'json',
  'sql',
  'bash',
  'ruby',
  'go',
  'rust',
  'kotlin',
  'swift',
  'php',
  'perl',
  'r',
  'lua',
  'yaml',
  'markdown',
  'powershell',
  'dos',
  'diff',
  'ini',
] as const

export type HighlightLanguage = (typeof HIGHLIGHT_LANGUAGES)[number]

type HljsCore = typeof import('highlight.js/lib/core').default
type LanguageModule = { default: Parameters<HljsCore['registerLanguage']>[1] }

function isHighlightLanguage(name: string): name is HighlightLanguage {
  return (HIGHLIGHT_LANGUAGES as readonly string[]).includes(name)
}

/** Maps a language id to its dynamic import factory (for tests / tooling). */
export function resolveLanguageModule(
  name: string,
): (() => Promise<LanguageModule>) | undefined {
  if (!isHighlightLanguage(name)) return undefined
  switch (name) {
    case 'javascript':
      return () => import('highlight.js/lib/languages/javascript')
    case 'typescript':
      return () => import('highlight.js/lib/languages/typescript')
    case 'python':
      return () => import('highlight.js/lib/languages/python')
    case 'java':
      return () => import('highlight.js/lib/languages/java')
    case 'cpp':
      return () => import('highlight.js/lib/languages/cpp')
    case 'csharp':
      return () => import('highlight.js/lib/languages/csharp')
    case 'xml':
      return () => import('highlight.js/lib/languages/xml')
    case 'css':
      return () => import('highlight.js/lib/languages/css')
    case 'json':
      return () => import('highlight.js/lib/languages/json')
    case 'sql':
      return () => import('highlight.js/lib/languages/sql')
    case 'bash':
      return () => import('highlight.js/lib/languages/bash')
    case 'ruby':
      return () => import('highlight.js/lib/languages/ruby')
    case 'go':
      return () => import('highlight.js/lib/languages/go')
    case 'rust':
      return () => import('highlight.js/lib/languages/rust')
    case 'kotlin':
      return () => import('highlight.js/lib/languages/kotlin')
    case 'swift':
      return () => import('highlight.js/lib/languages/swift')
    case 'php':
      return () => import('highlight.js/lib/languages/php')
    case 'perl':
      return () => import('highlight.js/lib/languages/perl')
    case 'r':
      return () => import('highlight.js/lib/languages/r')
    case 'lua':
      return () => import('highlight.js/lib/languages/lua')
    case 'yaml':
      return () => import('highlight.js/lib/languages/yaml')
    case 'markdown':
      return () => import('highlight.js/lib/languages/markdown')
    case 'powershell':
      return () => import('highlight.js/lib/languages/powershell')
    case 'dos':
      return () => import('highlight.js/lib/languages/dos')
    case 'diff':
      return () => import('highlight.js/lib/languages/diff')
    case 'ini':
      return () => import('highlight.js/lib/languages/ini')
    default: {
      const _exhaustive: never = name
      return _exhaustive
    }
  }
}

let coreReady: Promise<HljsCore> | null = null
const registeredLanguages = new Set<string>()
const languageLoads = new Map<string, Promise<boolean>>()

async function loadCore(): Promise<HljsCore> {
  if (!coreReady) {
    coreReady = import('highlight.js/lib/core').then((mod) => mod.default)
  }
  return coreReady
}

async function ensureLanguage(hljs: HljsCore, name: string): Promise<boolean> {
  if (registeredLanguages.has(name) || hljs.getLanguage(name)) {
    registeredLanguages.add(name)
    return true
  }

  const loader = resolveLanguageModule(name)
  if (!loader) return false

  let pending = languageLoads.get(name)
  if (!pending) {
    pending = (async () => {
      const mod = await loader()
      hljs.registerLanguage(name, mod.default)
      registeredLanguages.add(name)
      return true
    })().finally(() => {
      languageLoads.delete(name)
    })
    languageLoads.set(name, pending)
  }
  return pending
}

/** Returns highlighted HTML, or null if highlighting failed / no language hint. */
export async function highlightCode(
  code: string,
  languageHint?: string,
): Promise<string | null> {
  try {
    if (!languageHint) return null
    const hljs = await loadCore()
    const ready = await ensureLanguage(hljs, languageHint)
    if (!ready) return null
    return hljs.highlight(code, { language: languageHint, ignoreIllegals: true }).value
  } catch {
    return null
  }
}
