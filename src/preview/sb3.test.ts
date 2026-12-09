import JSZip from 'jszip'
import { describe, expect, it, vi } from 'vitest'
import { loadSb3FromZip, parseSb3ProjectJson, renderSb3Preview } from './sb3'

const TINY_PNG = Uint8Array.from([
  137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0,
  0, 0, 1, 8, 4, 0, 0, 0, 181, 28, 12, 2, 0, 0, 0, 11, 73, 68, 65, 84, 120, 218,
  99, 252, 255, 31, 0, 3, 3, 2, 0, 239, 167, 229, 191, 0, 0, 0, 0, 73, 69, 78, 68,
  174, 66, 96, 130,
])

describe('parseSb3ProjectJson', () => {
  it('summarizes stage and sprite targets with scripts and blocks', () => {
    const summary = parseSb3ProjectJson({
      targets: [
        {
          name: 'Stage',
          isStage: true,
          costumes: [{ name: 'backdrop1', md5ext: 'stage.png', dataFormat: 'png' }],
          sounds: [{ name: 'pop', md5ext: 'pop.wav', dataFormat: 'wav' }],
          blocks: {},
          variables: { score: ['score', 0] },
          lists: {},
        },
        {
          name: 'Cat',
          isStage: false,
          costumes: [{ name: 'costume1', md5ext: 'cat.png', dataFormat: 'png' }],
          sounds: [{ name: 'meow', md5ext: 'meow.wav', dataFormat: 'wav' }],
          blocks: {
            start: { parent: null },
            move: { parent: 'start' },
            second: { parent: null },
          },
          variables: { lives: ['lives', 3] },
          lists: { queue: ['queue', []] },
        },
      ],
      extensions: ['pen', 'music'],
    })

    expect(summary).toMatchObject({
      targetCount: 2,
      spriteCount: 1,
      scriptCount: 2,
      blockCount: 3,
      extensions: ['pen', 'music'],
    })
    expect(summary.targets[0]).toMatchObject({
      name: 'Stage',
      isStage: true,
      costumeCount: 1,
      soundCount: 1,
      variableCount: 1,
      listCount: 0,
      blockCount: 0,
      scriptCount: 0,
    })
    expect(summary.targets[1]).toMatchObject({
      name: 'Cat',
      isStage: false,
      costumeCount: 1,
      soundCount: 1,
      variableCount: 1,
      listCount: 1,
      blockCount: 3,
      scriptCount: 2,
    })
    expect(summary.targets[1]?.costumes[0]?.previewKind).toBe('raster')
  })
})

describe('loadSb3FromZip', () => {
  it('loads project.json from an in-memory sb3 zip', async () => {
    const zip = new JSZip()
    zip.file(
      'project.json',
      JSON.stringify({
        targets: [
          {
            name: 'Stage',
            isStage: true,
            costumes: [{ name: 'backdrop1', md5ext: 'stage.png', dataFormat: 'png' }],
            sounds: [],
            blocks: {},
            variables: {},
            lists: {},
          },
          {
            name: 'Sprite1',
            isStage: false,
            costumes: [{ name: 'costume1', md5ext: 'sprite.png', dataFormat: 'png' }],
            sounds: [],
            blocks: { top: { parent: null }, child: { parent: 'top' } },
            variables: {},
            lists: {},
          },
        ],
        extensions: ['translate'],
      }),
    )
    zip.file('stage.png', TINY_PNG)
    zip.file('sprite.png', TINY_PNG)

    const bytes = await zip.generateAsync({ type: 'uint8array' })
    const blob = new Blob([bytes.slice()], { type: 'application/x.scratch.sb3' })
    const { summary, zip: loadedZip } = await loadSb3FromZip(blob)

    expect(summary).toMatchObject({
      targetCount: 2,
      spriteCount: 1,
      scriptCount: 1,
      blockCount: 2,
      extensions: ['translate'],
    })
    expect(loadedZip.file('project.json')).toBeTruthy()
    expect(loadedZip.file('sprite.png')).toBeTruthy()
  })
})

describe('renderSb3Preview', () => {
  it('renders raster costume images and SVG placeholders, then cleans up object URLs', async () => {
    const revoke = vi.spyOn(URL, 'revokeObjectURL')
    const zip = new JSZip()
    zip.file(
      'project.json',
      JSON.stringify({
        targets: [
          {
            name: 'Stage',
            isStage: true,
            costumes: [
              { name: 'backdrop1', md5ext: 'stage.png', dataFormat: 'png' },
              { name: 'vector', md5ext: 'stage.svg', dataFormat: 'svg' },
            ],
            sounds: [],
            blocks: {},
            variables: {},
            lists: {},
          },
        ],
        extensions: [],
      }),
    )
    zip.file('stage.png', TINY_PNG)
    zip.file('stage.svg', '<svg xmlns="http://www.w3.org/2000/svg"></svg>')

    const bytes = await zip.generateAsync({ type: 'uint8array' })
    const blob = new Blob([bytes.slice()], { type: 'application/x.scratch.sb3' })
    const host = document.createElement('div')
    const cleanup = await renderSb3Preview(host, blob, 'demo.sb3')

    expect(host.querySelector('.msp-sb3')).toBeTruthy()
    expect(host.querySelectorAll('.msp-sb3-costume-image')).toHaveLength(1)
    expect(host.querySelector('.msp-sb3-costume-image')?.getAttribute('src')).toMatch(/^blob:/)
    expect(host.textContent).toContain('SVG')
    expect(host.querySelectorAll('img.msp-sb3-costume-image')).toHaveLength(1)
    // SVG must not be injected as live markup.
    expect(host.querySelector('svg')).toBeNull()

    cleanup()
    expect(revoke).toHaveBeenCalled()
    revoke.mockRestore()
  })
})
