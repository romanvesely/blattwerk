// Builds main + preload (CommonJS for Electron) and the renderer (vite).
import { build } from 'vite'
import { builtinModules } from 'node:module'

const external = ['electron', ...builtinModules, ...builtinModules.map((m) => `node:${m}`)]

export async function buildNode(watch = false) {
  for (const [name, entry] of [['main', 'src/main/main.ts'], ['preload', 'src/preload/preload.ts']]) {
    await build({
      configFile: false,
      logLevel: 'warn',
      build: {
        outDir: `out/${name}`,
        emptyOutDir: true,
        minify: false,
        sourcemap: true,
        lib: { entry, formats: ['cjs'], fileName: () => `${name}.cjs` },
        rollupOptions: { external },
        watch: watch ? {} : null,
      },
    })
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await buildNode()
  await build({ configFile: 'vite.config.ts', logLevel: 'warn' })
  console.log('built to out/')
}
