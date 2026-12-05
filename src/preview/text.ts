import { extensionOf, isCodeFilename } from '../lib/mime'

const MAX_CHARS = 400_000

export async function renderTextPreview(
  container: HTMLElement,
  blob: Blob,
  filename: string,
): Promise<() => void> {
  container.replaceChildren()

  let text = await blob.text()
  let truncated = false
  if (text.length > MAX_CHARS) {
    text = text.slice(0, MAX_CHARS)
    truncated = true
  }

  const toolbar = document.createElement('div')
  toolbar.className = 'msp-text-toolbar'

  const meta = document.createElement('p')
  meta.className = 'msp-muted'
  meta.textContent = truncated
    ? `${filename} · text preview truncated to ${MAX_CHARS.toLocaleString()} characters`
    : `${filename} · text preview`

  const copyBtn = document.createElement('button')
  copyBtn.type = 'button'
  copyBtn.className = 'msp-icon-btn'
  copyBtn.textContent = 'Copy'
  copyBtn.addEventListener('click', () => {
    void navigator.clipboard.writeText(text).then(() => {
      copyBtn.textContent = 'Copied'
      window.setTimeout(() => {
        copyBtn.textContent = 'Copy'
      }, 1200)
    })
  })

  toolbar.append(meta, copyBtn)

  const pre = document.createElement('pre')
  pre.className = 'msp-text'
  pre.tabIndex = 0

  if (isCodeFilename(filename)) {
    try {
      const hljs = (await import('highlight.js/lib/core')).default
      await registerLanguages(hljs)
      const lang = languageForExt(extensionOf(filename))
      const highlighted = lang
        ? hljs.highlight(text, { language: lang, ignoreIllegals: true }).value
        : hljs.highlightAuto(text).value
      pre.innerHTML = highlighted
      pre.classList.add('hljs')
    } catch {
      pre.textContent = text
    }
  } else {
    pre.textContent = text
  }

  container.append(toolbar, pre)
  return () => undefined
}

async function registerLanguages(
  hljs: typeof import('highlight.js/lib/core').default,
): Promise<void> {
  const mods = await Promise.all([
    import('highlight.js/lib/languages/javascript'),
    import('highlight.js/lib/languages/typescript'),
    import('highlight.js/lib/languages/python'),
    import('highlight.js/lib/languages/java'),
    import('highlight.js/lib/languages/cpp'),
    import('highlight.js/lib/languages/csharp'),
    import('highlight.js/lib/languages/xml'),
    import('highlight.js/lib/languages/css'),
    import('highlight.js/lib/languages/json'),
    import('highlight.js/lib/languages/sql'),
    import('highlight.js/lib/languages/bash'),
    import('highlight.js/lib/languages/ruby'),
    import('highlight.js/lib/languages/go'),
    import('highlight.js/lib/languages/rust'),
  ])
  const names = [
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
  ] as const
  names.forEach((name, i) => {
    hljs.registerLanguage(name, mods[i]!.default)
  })
}

function languageForExt(ext: string): string | undefined {
  switch (ext) {
    case 'js':
      return 'javascript'
    case 'ts':
      return 'typescript'
    case 'py':
      return 'python'
    case 'java':
      return 'java'
    case 'c':
    case 'h':
    case 'cpp':
    case 'hpp':
      return 'cpp'
    case 'cs':
      return 'csharp'
    case 'html':
    case 'htm':
    case 'xml':
      return 'xml'
    case 'css':
      return 'css'
    case 'json':
      return 'json'
    case 'sql':
      return 'sql'
    case 'sh':
    case 'bash':
      return 'bash'
    case 'rb':
      return 'ruby'
    case 'go':
      return 'go'
    case 'rs':
      return 'rust'
    default:
      return undefined
  }
}
