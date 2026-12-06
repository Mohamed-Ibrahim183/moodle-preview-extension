import { afterEach, describe, expect, it } from 'vitest'
import { findNavigateControl } from './navigateStudent'

afterEach(() => {
  document.body.innerHTML = ''
})

describe('findNavigateControl', () => {
  it('prefers data-action next-user / previous-user', () => {
    document.body.innerHTML = `
      <a data-action="next-user" href="?userid=2">Next</a>
      <a data-action="previous-user" href="?userid=1">Previous</a>
      <nav class="tertiary-navigation">
        <a data-action="next" href="/page/2">Page next</a>
      </nav>
    `
    expect(findNavigateControl(document, 'next', '1')?.getAttribute('data-action')).toBe(
      'next-user',
    )
    expect(findNavigateControl(document, 'prev', '2')?.getAttribute('data-action')).toBe(
      'previous-user',
    )
  })

  it('falls back to id_nextuser / id_previoususer', () => {
    document.body.innerHTML = `
      <button id="id_nextuser" type="button">›</button>
      <button id="id_previoususer" type="button">‹</button>
    `
    expect(findNavigateControl(document, 'next')?.id).toBe('id_nextuser')
    expect(findNavigateControl(document, 'prev')?.id).toBe('id_previoususer')
  })

  it('uses assign-user-navigation next/previous classes', () => {
    document.body.innerHTML = `
      <div class="assign-user-navigation">
        <a class="previous" href="?userid=1">Prev</a>
        <a class="next" href="?userid=3">Next</a>
      </div>
    `
    expect(findNavigateControl(document, 'next', '2')?.classList.contains('next')).toBe(true)
    expect(findNavigateControl(document, 'prev', '2')?.classList.contains('previous')).toBe(
      true,
    )
  })

  it('uses user-selector short data-action next/previous', () => {
    document.body.innerHTML = `
      <div class="user-selector">
        <a data-action="previous" href="?userid=1">‹</a>
        <a data-action="next" href="?userid=3">›</a>
      </div>
    `
    expect(findNavigateControl(document, 'next', '2')?.getAttribute('data-action')).toBe(
      'next',
    )
    expect(findNavigateControl(document, 'prev', '2')?.getAttribute('data-action')).toBe(
      'previous',
    )
  })

  it('does not match bare tertiary-navigation data-action next/previous', () => {
    document.body.innerHTML = `
      <nav class="tertiary-navigation">
        <a data-action="previous" href="/page/1">Previous page</a>
        <a data-action="next" href="/page/2">Next page</a>
      </nav>
      <a href="?userid=99">Unrelated next student link text</a>
    `
    expect(findNavigateControl(document, 'next', '1')).toBe(null)
    expect(findNavigateControl(document, 'prev', '1')).toBe(null)
  })

  it('does not match arbitrary next-student text links', () => {
    document.body.innerHTML = `
      <a href="?userid=3">Next student</a>
      <button type="button">Next user</button>
    `
    expect(findNavigateControl(document, 'next', '2')).toBe(null)
  })

  it('picks adjacent tertiary userid links relative to current user', () => {
    document.body.innerHTML = `
      <nav class="tertiary-navigation">
        <a href="https://moodle.example/mod/assign/view.php?id=1&userid=10">A</a>
        <a href="https://moodle.example/mod/assign/view.php?id=1&userid=20">B</a>
        <a href="https://moodle.example/mod/assign/view.php?id=1&userid=30">C</a>
      </nav>
    `
    const next = findNavigateControl(document, 'next', '20')
    expect(next).toBeInstanceOf(HTMLAnchorElement)
    expect((next as HTMLAnchorElement).href).toContain('userid=30')

    const prev = findNavigateControl(document, 'prev', '20')
    expect(prev).toBeInstanceOf(HTMLAnchorElement)
    expect((prev as HTMLAnchorElement).href).toContain('userid=10')
  })
})
