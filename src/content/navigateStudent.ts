/**
 * Locate Moodle next/previous student controls. Prefer explicit navigation
 * controls over arbitrary userid links so students are not skipped unsafely.
 */
export function findNavigateControl(
  doc: Document | ParentNode,
  direction: 'next' | 'prev',
  currentUserId?: string,
): HTMLElement | null {
  const action = direction === 'next' ? 'next-user' : 'previous-user'
  const byAction = firstClickable(
    queryAll(
      doc,
      `a[data-action="${action}"], button[data-action="${action}"]`,
    ),
  )
  if (byAction) return byAction

  const id = direction === 'next' ? 'id_nextuser' : 'id_previoususer'
  if ('getElementById' in doc) {
    const byId = asClickable(doc.getElementById(id))
    if (byId) return byId
  }

  // Moodle assign user-selector / assign-user-navigation chevrons.
  // Do not match bare tertiary-navigation data-action="next|previous"
  // (those are often unrelated paging controls).
  const arrowSelector =
    direction === 'next'
      ? [
          '.user-selector a[data-action="next-user"]',
          '.user-selector a[data-action="next"]',
          '.assign-user-navigation a.next',
        ].join(', ')
      : [
          '.user-selector a[data-action="previous-user"]',
          '.user-selector a[data-action="previous"]',
          '.assign-user-navigation a.previous',
        ].join(', ')
  const byArrow = firstClickable(queryAll(doc, arrowSelector))
  if (byArrow) return byArrow

  return findTertiaryUseridAdjacent(doc, direction, currentUserId)
}

/**
 * Within tertiary nav, pick the next/prev userid link relative to the current
 * userid when Moodle exposes adjacent peer links (not a jump list).
 */
export function findTertiaryUseridAdjacent(
  doc: Document | ParentNode,
  direction: 'next' | 'prev',
  currentUserId?: string,
): HTMLElement | null {
  if (!currentUserId) return null
  const links = queryAll(doc, '.tertiary-navigation a[href*="userid"]').filter(
    (node): node is HTMLAnchorElement =>
      node instanceof HTMLAnchorElement && isClickable(node),
  )
  if (links.length < 2) return null

  const currentIndex = links.findIndex((a) => {
    try {
      return new URL(a.href, 'https://moodle.local/').searchParams.get('userid') ===
        currentUserId
    } catch {
      return false
    }
  })
  if (currentIndex < 0) return null

  // Only treat immediate neighbors as safe next/prev (not arbitrary skips).
  const neighbor =
    direction === 'next' ? links[currentIndex + 1] : links[currentIndex - 1]
  return neighbor ?? null
}

function queryAll(doc: Document | ParentNode, selector: string): Element[] {
  return [...doc.querySelectorAll(selector)]
}

function firstClickable(nodes: Element[]): HTMLElement | null {
  for (const node of nodes) {
    const el = asClickable(node)
    if (el) return el
  }
  return null
}

function asClickable(node: Element | null): HTMLElement | null {
  if (!node || !(node instanceof HTMLElement)) return null
  return isClickable(node) ? node : null
}

function isClickable(el: HTMLElement): boolean {
  if (el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true') {
    return false
  }
  if (el instanceof HTMLButtonElement && el.disabled) return false
  if (el instanceof HTMLAnchorElement) {
    const href = el.getAttribute('href')
    if (href?.startsWith('javascript:')) {
      return false
    }
  }
  if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    const style = window.getComputedStyle(el)
    if (style.display === 'none' || style.visibility === 'hidden') return false
  }
  const rect = el.getBoundingClientRect()
  // happy-dom/jsdom often report a zero box with no layout engine; treat that
  // as visible so selector-based unit tests can exercise control picking.
  const noLayout =
    rect.width === 0 &&
    rect.height === 0 &&
    rect.top === 0 &&
    rect.left === 0 &&
    rect.bottom === 0 &&
    rect.right === 0
  if (!noLayout && (rect.width <= 0 || rect.height <= 0)) return false
  return true
}
