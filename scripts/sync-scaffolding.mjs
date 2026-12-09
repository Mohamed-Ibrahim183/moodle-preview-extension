import { copyFileSync, mkdirSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const scaffoldingSrc = join(root, 'node_modules', '@turbowarp', 'scaffolding', 'dist')
const scaffoldingDest = join(root, 'public', 'scaffolding')
const playerSrc = join(root, 'sb3-player', 'player.js')
const playerDestDir = join(root, 'public', 'sb3-player')

mkdirSync(scaffoldingDest, { recursive: true })
for (const name of ['scaffolding-min.js', 'extension worker.js']) {
  const from = join(scaffoldingSrc, name)
  if (!existsSync(from)) {
    throw new Error(`Missing scaffolding asset: ${from}`)
  }
  copyFileSync(from, join(scaffoldingDest, name))
}

if (!existsSync(playerSrc)) {
  throw new Error(`Missing Scratch player script: ${playerSrc}`)
}
mkdirSync(playerDestDir, { recursive: true })
copyFileSync(playerSrc, join(playerDestDir, 'player.js'))

console.log('Synced TurboWarp scaffolding + sb3-player assets into public/')
