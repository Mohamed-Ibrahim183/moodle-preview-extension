import { describe, expect, it } from 'vitest'
import { joinSource, parseNotebook, parseOutputs } from './ipynb'

describe('joinSource', () => {
  it('joins array sources and passes through strings', () => {
    expect(joinSource(['print(1)\n', 'print(2)'])).toBe('print(1)\nprint(2)')
    expect(joinSource('hello')).toBe('hello')
    expect(joinSource(undefined)).toBe('')
  })
})

describe('parseNotebook', () => {
  it('parses markdown and code cells with outputs', () => {
    const nb = {
      metadata: { kernelspec: { language: 'python' } },
      cells: [
        { cell_type: 'markdown', source: ['# Title\n', 'Intro'] },
        {
          cell_type: 'code',
          source: 'print("hi")\n',
          outputs: [
            { output_type: 'stream', name: 'stdout', text: ['hi\n'] },
            {
              output_type: 'execute_result',
              data: { 'text/plain': '42' },
            },
            {
              output_type: 'display_data',
              data: { 'image/png': 'abc123' },
            },
            {
              output_type: 'error',
              ename: 'ValueError',
              evalue: 'bad',
              traceback: ['Traceback...', 'ValueError: bad'],
            },
          ],
        },
        { cell_type: 'raw', source: ['raw'] },
      ],
    }

    const parsed = parseNotebook(JSON.stringify(nb))
    expect(parsed.language).toBe('python')
    expect(parsed.cells).toHaveLength(3)
    expect(parsed.cells[0]).toMatchObject({
      cellType: 'markdown',
      source: '# Title\nIntro',
    })
    expect(parsed.cells[1]?.cellType).toBe('code')
    expect(parsed.cells[1]?.outputs).toEqual([
      { kind: 'text', text: 'hi\n' },
      { kind: 'text', text: '42' },
      { kind: 'image', mime: 'image/png', data: 'abc123' },
      { kind: 'error', text: 'ValueError: bad\nTraceback...\nValueError: bad' },
    ])
    expect(parsed.cells[2]?.cellType).toBe('raw')
  })

  it('throws on invalid notebook JSON', () => {
    expect(() => parseNotebook('{not-json')).toThrow(/Invalid notebook/)
    expect(() => parseNotebook('{"cells":null}')).toThrow(/Invalid notebook/)
  })
})

describe('parseOutputs', () => {
  it('ignores HTML/SVG payloads and only allows raster image mimes', () => {
    const outputs = parseOutputs([
      {
        output_type: 'display_data',
        data: {
          'text/html': '<img src=x onerror=alert(1)>',
          'image/svg+xml': '<svg onload="alert(1)"></svg>',
          'text/plain': 'safe plain',
        },
      },
      {
        output_type: 'display_data',
        data: { 'image/png': 'cG5n' },
      },
    ])

    expect(outputs).toEqual([
      { kind: 'text', text: 'safe plain' },
      { kind: 'image', mime: 'image/png', data: 'cG5n' },
    ])
  })
})
