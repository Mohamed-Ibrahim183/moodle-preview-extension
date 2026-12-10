import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  countWords,
  extractOnlineTextElement,
  plainTextOf,
  renderOnlineTextPreview,
  sanitizeOnlineTextHtml,
} from './onlinetext'

const BASE = 'https://host.example/moodle/mod/assign/view.php?id=5&sid=9&plugin=onlinetext&action=viewpluginassignsubmission'

function parse(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html')
}

function sanitize(html: string, baseUrl = BASE): HTMLElement {
  const source = parse(`<div id="src">${html}</div>`).getElementById('src')!
  const out = document.createElement('div')
  out.appendChild(sanitizeOnlineTextHtml(source, document, baseUrl))
  return out
}

afterEach(() => {
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
})

describe('extractOnlineTextElement', () => {
  it('prefers .submissionfull over other candidates', () => {
    const doc = parse(`
      <div id="region-main">
        <div class="summary_assignsubmission_onlinetext_9">summary</div>
        <div class="submissionfull"><p>full body</p></div>
        <div class="no-overflow">other</div>
      </div>`)
    expect(extractOnlineTextElement(doc)?.textContent?.trim()).toBe('full body')
  })

  it('falls back to the full_ box, then #region-main .no-overflow', () => {
    expect(
      extractOnlineTextElement(parse('<div class="full_assignsubmission_onlinetext_9">F</div>'))?.textContent,
    ).toBe('F')
    expect(
      extractOnlineTextElement(parse('<div id="region-main"><div class="no-overflow">N</div></div>'))
        ?.textContent,
    ).toBe('N')
    expect(extractOnlineTextElement(parse('<p>nothing</p>'))).toBeNull()
  })
})

describe('sanitizeOnlineTextHtml', () => {
  it('drops dangerous elements with their content', () => {
    const out = sanitize(`
      <p>keep</p>
      <script>alert(1)</script><style>p{}</style><iframe srcdoc="<p>if</p>"></iframe>
      <form><input value="x"><button>b</button></form>
      <svg><text>svgtext</text></svg><object>o</object><embed><noscript>ns</noscript>
      <template>t</template><textarea>ta</textarea><math>m</math>`)
    expect(out.querySelector('script, style, iframe, form, input, button, svg, object, embed, noscript, template, textarea, math')).toBeNull()
    expect(out.textContent?.replace(/\s+/g, ' ').trim()).toBe('keep')
  })

  it('strips on* handlers and non-allowlisted attributes', () => {
    const out = sanitize('<p onclick="evil()" class="c" id="i" title="t" onmouseover="x">hi</p>')
    const p = out.querySelector('p')!
    expect(p.getAttribute('onclick')).toBeNull()
    expect(p.getAttribute('onmouseover')).toBeNull()
    expect(p.getAttribute('class')).toBeNull()
    expect(p.getAttribute('id')).toBeNull()
    expect(p.getAttribute('title')).toBe('t')
  })

  it('removes javascript: hrefs and src', () => {
    const out = sanitize(
      '<a href="javascript:alert(1)">a</a><a href=" JaVaScRiPt:alert(1)">b</a><img src="javascript:alert(1)">',
    )
    for (const a of Array.from(out.querySelectorAll('a'))) expect(a.hasAttribute('href')).toBe(false)
    expect(out.querySelector('img')!.hasAttribute('src')).toBe(false)
  })

  it('unwraps unknown wrapper tags but keeps their text', () => {
    const out = sanitize('<custom-el><blink>Hello <b>world</b></blink></custom-el>')
    expect(out.querySelector('custom-el, blink')).toBeNull()
    expect(out.querySelector('b')?.textContent).toBe('world')
    expect(out.textContent).toBe('Hello world')
  })

  it('resolves relative img src against baseUrl', () => {
    const out = sanitize('<img src="../../pluginfile.php/1/a.png" alt="a">')
    expect(out.querySelector('img')!.getAttribute('src')).toBe(
      'https://host.example/moodle/pluginfile.php/1/a.png',
    )
  })

  it('forces target=_blank and rel=noopener on links', () => {
    const out = sanitize('<a href="https://example.com" target="_self" rel="opener">x</a>')
    const a = out.querySelector('a')!
    expect(a.getAttribute('href')).toBe('https://example.com/')
    expect(a.getAttribute('target')).toBe('_blank')
    expect(a.getAttribute('rel')).toContain('noopener')
  })

  it('allows data:image/png src but not data:text/html', () => {
    const out = sanitize(
      '<img src="data:image/png;base64,iVBORw0KGgo="><img src="data:text/html;base64,PHNjcmlwdD4="><a href="data:text/html,<script>1</script>">d</a>',
    )
    const imgs = out.querySelectorAll('img')
    expect(imgs[0]!.getAttribute('src')).toBe('data:image/png;base64,iVBORw0KGgo=')
    expect(imgs[1]!.hasAttribute('src')).toBe(false)
    expect(out.querySelector('a')!.hasAttribute('href')).toBe(false)
  })

  it('drops the Moodle expand/contract icon links', () => {
    const out = sanitize('<a class="expandsummaryicon" href="#"><i class="icon"></i>x</a><p>t</p>')
    expect(out.textContent).toBe('t')
  })
})

describe('plainTextOf / countWords', () => {
  it('separates block elements with newlines', () => {
    const el = parse('<div id="r"><p>One</p><p>Two</p><ul><li>a</li><li>b</li></ul>x<br>y</div>').getElementById('r')!
    const text = plainTextOf(el)
    expect(text.startsWith('One\nTwo\n')).toBe(true)
    expect(text.split(/\n+/)).toEqual(['One', 'Two', 'a', 'b', 'x', 'y'])
    expect(text).not.toMatch(/\n{3,}/)
  })

  it('counts words across whitespace', () => {
    expect(countWords('  one two\nthree\tfour  ')).toBe(4)
    expect(countWords('')).toBe(0)
    expect(countWords('   ')).toBe(0)
  })
})

describe('renderOnlineTextPreview', () => {
  const moodlePage = (inner: string, bodyAttrs = 'id="page-mod-assign-view"') =>
    new Blob(
      [
        `<!doctype html><html><head><title>t</title><script>window.x=1</script></head>
         <body ${bodyAttrs}><div id="region-main"><div class="submissionfull">${inner}</div></div></body></html>`,
      ],
      { type: 'text/html' },
    )

  it('renders sanitized body and word count', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    await renderOnlineTextPreview(
      container,
      moodlePage('<p>Hello brave new world</p><script>bad()</script><img src="img/a.png">'),
      'Online text',
      undefined,
      BASE,
    )
    const body = container.querySelector('.msp-onlinetext-body')!
    expect(body).not.toBeNull()
    expect(body.querySelector('script')).toBeNull()
    expect(body.textContent).toContain('Hello brave new world')
    expect(body.querySelector('img')!.getAttribute('src')).toBe(
      'https://host.example/moodle/mod/assign/img/a.png',
    )
    expect(container.textContent).toMatch(/4 words/)
  })

  it('shows a session-expired error for the Moodle login page', async () => {
    const container = document.createElement('div')
    const blob = new Blob(
      ['<html><body id="page-login-index"><form id="login"><input name="username"></form></body></html>'],
      { type: 'text/html' },
    )
    await renderOnlineTextPreview(container, blob, 'Online text', undefined, BASE)
    expect(container.querySelector('.msp-onlinetext-body')).toBeNull()
    expect(container.querySelector('.msp-error')?.textContent).toMatch(/session expired/i)
  })

  it('delegates a single-URL online text to the link submission UI', async () => {
    vi.stubGlobal('chrome', {
      runtime: { sendMessage: vi.fn(async () => ({ ok: false })) },
      permissions: { contains: vi.fn(async () => false), request: vi.fn(async () => false) },
    })
    const container = document.createElement('div')
    document.body.appendChild(container)
    await renderOnlineTextPreview(
      container,
      moodlePage('<p><a href="https://github.com/student/repo">https://github.com/student/repo</a></p>'),
      'Online text',
      undefined,
      BASE,
    )
    expect(container.querySelector('.msp-link-submission')).not.toBeNull()
    expect(container.querySelector('.msp-onlinetext-body')).toBeNull()
  })
})
