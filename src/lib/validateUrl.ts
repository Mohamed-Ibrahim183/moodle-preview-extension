import { getAllowedOrigins, getHostConfig } from './host'
import { isOnlineTextUrl } from './mime'

const ALLOWED_PATH =
  /pluginfile\.php|submission_files|introattachment|area=submission|mod_assign\/submission/i

export function assertUrlAgainstOrigin(urlString: string, moodleOrigin: string): URL {
  let url: URL
  try {
    url = new URL(urlString)
  } catch {
    throw new Error('Invalid submission URL.')
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('Only http(s) Moodle file URLs can be previewed.')
  }

  if (url.origin !== moodleOrigin) {
    throw new Error('File URL is outside the configured Moodle site.')
  }

  const haystack = `${url.pathname}${url.search}`
  if (!ALLOWED_PATH.test(haystack) && !isOnlineTextUrl(url.href)) {
    throw new Error('URL does not look like a Moodle submission file.')
  }

  return url
}

export function assertUrlAgainstOrigins(urlString: string, origins: string[]): URL {
  let url: URL
  try {
    url = new URL(urlString)
  } catch {
    throw new Error('Invalid submission URL.')
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('Only http(s) Moodle file URLs can be previewed.')
  }

  if (!origins.includes(url.origin)) {
    throw new Error('File URL is outside the configured Moodle site.')
  }

  const haystack = `${url.pathname}${url.search}`
  if (!ALLOWED_PATH.test(haystack) && !isOnlineTextUrl(url.href)) {
    throw new Error('URL does not look like a Moodle submission file.')
  }

  return url
}

export async function assertAllowedSubmissionUrl(urlString: string): Promise<URL> {
  const origins = await getAllowedOrigins()
  if (origins.length === 0) {
    const config = await getHostConfig()
    if (!config?.moodleOrigin) {
      throw new Error('Configure your Moodle site in Options before previewing.')
    }
    return assertUrlAgainstOrigin(urlString, config.moodleOrigin)
  }
  return assertUrlAgainstOrigins(urlString, origins)
}
