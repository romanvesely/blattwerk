// Dev: vite dev server for the renderer, main/preload built once, Electron started against the server.
import { createServer } from 'vite'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { buildNode } from './build.mjs'

await buildNode()
const server = await createServer({ configFile: 'vite.config.ts' })
await server.listen()
const url = server.resolvedUrls.local[0]
const electron = createRequire(import.meta.url)('electron')
const child = spawn(electron, ['out/main/main.cjs', ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: { ...process.env, BLATTWERK_DEV_URL: url },
})
child.on('exit', async (code) => {
  await server.close()
  process.exit(code ?? 0)
})
