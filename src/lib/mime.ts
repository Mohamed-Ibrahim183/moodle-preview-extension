import type { PreviewKind } from './types'

const IMAGE_EXT = new Set([
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'bmp',
  'tif',
  'tiff',
  'avif',
  'heic',
  'heif',
  'hif',
])
const VIDEO_EXT = new Set(['mp4', 'webm', 'mov'])
const AUDIO_EXT = new Set(['mp3', 'wav', 'm4a'])
const PDF_EXT = new Set(['pdf'])
const CSV_EXT = new Set(['csv', 'tsv'])
const XLSX_EXT = new Set(['xlsx', 'xls', 'xlsm', 'ods'])
const DOCX_EXT = new Set(['docx'])
const SB3_EXT = new Set(['sb3'])
const ARCHIVE_EXT = new Set(['zip', 'rar', '7z'])
const PPTX_EXT = new Set(['pptx', 'pptm', 'ppsx'])

/** OOXML presentation family — never treat bare legacy binary PPT MIME as these. */
const PPTX_OOXML_MIME = new Set([
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.openxmlformats-officedocument.presentationml.slideshow',
  'application/vnd.ms-powerpoint.presentation.macroEnabled.12',
  'application/vnd.ms-powerpoint.slideshow.macroEnabled.12',
])
const IPYNB_EXT = new Set(['ipynb'])

/** Extensionless filenames that are still plain text / source. */
const TEXT_BASENAME = new Set([
  'makefile',
  'gnumakefile',
  'dockerfile',
  'containerfile',
  'gemfile',
  'rakefile',
  'procfile',
  'vagrantfile',
  'brewfile',
  'pipfile',
  'cmakelists.txt',
  'readme',
  'license',
  'licence',
  'changelog',
  'authors',
  'contributors',
  'copying',
  'notice',
  'todo',
  'gitignore',
  'gitattributes',
  'editorconfig',
  'npmrc',
  'nvmrc',
  'babelrc',
  'eslintrc',
  'prettierrc',
  'dockerignore',
  'env',
  'env.example',
  'env.local',
  'env.development',
  'env.production',
  'env.test',
])

/**
 * Broad text/code coverage. Prefer this allowlist over "any unknown extension"
 * so binary formats stay unsupported.
 */
const TEXT_EXT = new Set([
  // prose / config
  'txt',
  'md',
  'markdown',
  'mdx',
  'rst',
  'adoc',
  'asciidoc',
  'log',
  'json',
  'jsonc',
  'json5',
  'xml',
  'xsl',
  'xsd',
  'html',
  'htm',
  'xhtml',
  'css',
  'scss',
  'sass',
  'less',
  'yaml',
  'yml',
  'toml',
  'ini',
  'cfg',
  'conf',
  'config',
  'properties',
  'env',
  'rtf',
  'tex',
  'bib',
  // web / JS
  'js',
  'mjs',
  'cjs',
  'jsx',
  'ts',
  'mts',
  'cts',
  'tsx',
  'vue',
  'svelte',
  'astro',
  // python / data
  'py',
  'pyw',
  'pyi',
  'pyx',
  'pxd',
  'r',
  'rmd',
  'jl',
  'matlab',
  'm',
  // systems / compiled
  'c',
  'cc',
  'cxx',
  'cpp',
  'h',
  'hh',
  'hpp',
  'hxx',
  'cs',
  'fs',
  'fsx',
  'f',
  'f90',
  'f95',
  'for',
  'go',
  'rs',
  'swift',
  'kt',
  'kts',
  'java',
  'scala',
  'sc',
  'groovy',
  'gradle',
  'dart',
  'zig',
  'nim',
  'd',
  'v',
  'vala',
  // scripting
  'rb',
  'erb',
  'php',
  'phtml',
  'pl',
  'pm',
  't',
  'lua',
  'tcl',
  'sh',
  'bash',
  'zsh',
  'fish',
  'ps1',
  'psm1',
  'psd1',
  'bat',
  'cmd',
  'awk',
  'sed',
  // sql / data
  'sql',
  'pgsql',
  'mysql',
  'graphql',
  'gql',
  'prisma',
  // mobile / other
  'mm',
  'mli',
  'ml',
  'ex',
  'exs',
  'erl',
  'hrl',
  'clj',
  'cljs',
  'cljc',
  'edn',
  'hs',
  'lhs',
  'elm',
  'purs',
  'raku',
  'rakumod',
  'coffee',
  'litcoffee',
  'hbs',
  'ejs',
  'pug',
  'jade',
  'twig',
  'liquid',
  'mustache',
  'njk',
  // build / infra
  'cmake',
  'make',
  'mk',
  'ninja',
  'dockerfile',
  'tf',
  'tfvars',
  'hcl',
  'nix',
  'bzl',
  'bazel',
  'proto',
  'thrift',
  'avsc',
  // docs-ish text
  'org',
  'pod',
  'diff',
  'patch',
  'gitignore',
  'gitattributes',
  'editorconfig',
  'npmignore',
  'dockerignore',
  'eslintrc',
  'prettierrc',
  'babelrc',
  'map',
])
/** Subset that should get syntax highlighting when previewed as text. */
const CODE_EXT = new Set([
  'js',
  'mjs',
  'cjs',
  'jsx',
  'ts',
  'mts',
  'cts',
  'tsx',
  'vue',
  'svelte',
  'astro',
  'css',
  'scss',
  'sass',
  'less',
  'html',
  'htm',
  'xhtml',
  'xml',
  'xsl',
  'xsd',
  'json',
  'jsonc',
  'json5',
  'yaml',
  'yml',
  'toml',
  'ini',
  'cfg',
  'conf',
  'properties',
  'py',
  'pyw',
  'pyi',
  'r',
  'rmd',
  'jl',
  'm',
  'c',
  'cc',
  'cxx',
  'cpp',
  'h',
  'hh',
  'hpp',
  'hxx',
  'cs',
  'fs',
  'fsx',
  'go',
  'rs',
  'swift',
  'kt',
  'kts',
  'java',
  'scala',
  'sc',
  'groovy',
  'gradle',
  'dart',
  'zig',
  'nim',
  'rb',
  'erb',
  'php',
  'phtml',
  'pl',
  'pm',
  'lua',
  'sh',
  'bash',
  'zsh',
  'fish',
  'ps1',
  'psm1',
  'psd1',
  'bat',
  'cmd',
  'sql',
  'graphql',
  'gql',
  'prisma',
  'mm',
  'ml',
  'mli',
  'ex',
  'exs',
  'erl',
  'hrl',
  'clj',
  'cljs',
  'cljc',
  'hs',
  'lhs',
  'elm',
  'coffee',
  'tex',
  'diff',
  'patch',
  'cmake',
  'make',
  'mk',
  'tf',
  'tfvars',
  'hcl',
  'nix',
  'proto',
  'dockerfile',
])

const CODE_BASENAME = new Set([
  'makefile',
  'gnumakefile',
  'dockerfile',
  'containerfile',
  'gemfile',
  'rakefile',
  'procfile',
  'vagrantfile',
  'brewfile',
  'pipfile',
  'cmakelists.txt',
])

export function extensionOf(filenameOrUrl: string): string {
  const cleaned = filenameOrUrl.split('?')[0]?.split('#')[0] ?? ''
  const base = cleaned.includes('/') ? (cleaned.split('/').pop() ?? cleaned) : cleaned
  const dot = base.lastIndexOf('.')
  if (dot < 0) return ''
  return base.slice(dot + 1).toLowerCase()
}

function basenameOf(filenameOrUrl: string): string {
  const cleaned = filenameOrUrl.split('?')[0]?.split('#')[0] ?? ''
  const base = cleaned.includes('/') ? (cleaned.split('/').pop() ?? cleaned) : cleaned
  return base.toLowerCase()
}

export function filenameFromUrl(url: string, fallback = 'submission'): string {
  try {
    const path = new URL(url).pathname
    const last = path.split('/').filter(Boolean).pop()
    if (last && last.includes('.')) return decodeURIComponent(last)
  } catch {
    // ignore
  }
  return fallback
}

export function detectPreviewKind(
  filename: string,
  contentType?: string | null,
): PreviewKind {
  const mime = (contentType ?? '').split(';')[0]?.trim().toLowerCase() ?? ''
  const ext = extensionOf(filename)
  const base = basenameOf(filename)

  // Prefer MIME when it clearly conflicts with a dangerous mismatch (e.g. HTML labeled .pdf)
  if (mime === 'image/svg+xml') {
    return 'unsupported'
  }
  // HTML/XHTML named as PDF/image must stay blocked; plain .html/.htm files use text preview.
  if (
    (mime === 'text/html' || mime === 'application/xhtml+xml') &&
    !TEXT_EXT.has(ext) &&
    !TEXT_BASENAME.has(base)
  ) {
    return 'unsupported'
  }

  if (mime.startsWith('image/') && mime !== 'image/svg+xml') return 'image'
  if (mime.startsWith('video/')) return 'video'
  if (mime.startsWith('audio/')) return 'audio'
  if (mime === 'application/pdf') return 'pdf'
  if (mime === 'text/csv' || mime === 'text/tab-separated-values') return 'csv'
  if (
    mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
    mime === 'application/vnd.ms-excel' ||
    mime === 'application/vnd.oasis.opendocument.spreadsheet'
  ) {
    return 'xlsx'
  }
  if (
    mime ===
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    return 'docx'
  }
  if (PPTX_OOXML_MIME.has(mime)) {
    return 'pptx'
  }
  // Legacy binary MIME is ambiguous (.ppt vs mislabeled OOXML). Only trust it
  // when the filename extension is an OOXML pptx-family type.
  if (mime === 'application/vnd.ms-powerpoint' && PPTX_EXT.has(ext)) {
    return 'pptx'
  }
  if (
    mime === 'application/x.scratch.sb3' ||
    mime === 'application/vnd.scratch.sb3' ||
    SB3_EXT.has(ext)
  ) {
    return 'sb3'
  }
  if (
    mime === 'application/zip' ||
    mime === 'application/x-zip-compressed' ||
    mime === 'multipart/x-zip' ||
    mime === 'application/vnd.rar' ||
    mime === 'application/x-rar-compressed' ||
    mime === 'application/x-7z-compressed'
  ) {
    return 'archive'
  }
  if (mime === 'application/x-ipynb+json' || mime === 'application/vnd.jupyter') {
    return 'ipynb'
  }
  if (
    mime.startsWith('text/') ||
    mime === 'application/json' ||
    mime === 'application/xml' ||
    mime === 'application/javascript' ||
    mime === 'application/typescript' ||
    mime === 'application/ecmascript' ||
    mime === 'application/x-javascript' ||
    mime === 'application/x-typescript' ||
    mime === 'application/x-sh' ||
    mime === 'application/x-csh' ||
    mime === 'application/x-httpd-php' ||
    mime === 'application/x-python' ||
    mime === 'application/x-python-code' ||
    mime === 'application/sql' ||
    mime === 'application/graphql' ||
    mime === 'application/toml' ||
    mime === 'application/x-yaml' ||
    mime === 'application/yaml'
  ) {
    // JSON downloads named .ipynb should still open as notebooks.
    if (ext === 'ipynb') return 'ipynb'
    return 'text'
  }

  if (IMAGE_EXT.has(ext)) return 'image'
  if (VIDEO_EXT.has(ext)) return 'video'
  if (AUDIO_EXT.has(ext)) return 'audio'
  if (PDF_EXT.has(ext)) return 'pdf'
  if (CSV_EXT.has(ext)) return 'csv'
  if (XLSX_EXT.has(ext)) return 'xlsx'
  if (DOCX_EXT.has(ext)) return 'docx'
  if (SB3_EXT.has(ext)) return 'sb3'
  if (PPTX_EXT.has(ext)) return 'pptx'
  if (ARCHIVE_EXT.has(ext)) return 'archive'
  if (IPYNB_EXT.has(ext)) return 'ipynb'
  if (TEXT_EXT.has(ext) || TEXT_BASENAME.has(base)) return 'text'

  return 'unsupported'
}

export const ONLINE_TEXT_FILENAME = 'Online text'

/**
 * Moodle's full-view page for an online text submission:
 * /mod/assign/view.php?id=<cmid>&sid=<submissionid>&plugin=onlinetext&action=viewpluginassignsubmission
 */
export function isOnlineTextUrl(urlString: string): boolean {
  try {
    const url = new URL(urlString)
    return (
      /\/mod\/assign\/view\.php$/i.test(url.pathname) &&
      url.searchParams.get('action') === 'viewpluginassignsubmission' &&
      url.searchParams.get('plugin') === 'onlinetext' &&
      /^\d+$/.test(url.searchParams.get('sid') ?? '')
    )
  } catch {
    return false
  }
}

export function onlineTextUrl(pageHref: string, cmid: string, sid: string): string {
  const url = new URL(pageHref)
  url.pathname = url.pathname.replace(/[^/]*$/, 'view.php')
  url.search = ''
  url.hash = ''
  url.searchParams.set('id', cmid)
  url.searchParams.set('sid', sid)
  url.searchParams.set('plugin', 'onlinetext')
  url.searchParams.set('action', 'viewpluginassignsubmission')
  return url.href
}

/** Kind for a submission entry; online text is identified by URL, not filename. */
export function detectPreviewKindForFile(
  file: { url: string; filename: string },
  contentType?: string | null,
): PreviewKind {
  if (isOnlineTextUrl(file.url)) return 'onlinetext'
  return detectPreviewKind(file.filename, contentType)
}

export function isLikelyPreviewableFilename(filename: string): boolean {
  return detectPreviewKind(filename) !== 'unsupported'
}

export function looksLikePdf(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 5) return false
  const head = String.fromCharCode(bytes[0]!, bytes[1]!, bytes[2]!, bytes[3]!, bytes[4]!)
  return head === '%PDF-'
}

export function isCodeFilename(filename: string): boolean {
  const ext = extensionOf(filename)
  const base = basenameOf(filename)
  return CODE_EXT.has(ext) || CODE_BASENAME.has(base)
}
