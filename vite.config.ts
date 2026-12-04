import { defineConfig, type Plugin } from 'vite'
import { cpSync, existsSync, createReadStream } from 'node:fs'
import { join, resolve, sep } from 'node:path'

// MathJax 4 loads its components and font data at runtime from paths beside its main file:
// node_modules/mathjax and the SVG part of @mathjax/mathjax-newcm-font are served as /vendor/…
const VENDOR: [string, string, (p: string) => boolean][] = [
  ['node_modules/mathjax', 'vendor/mathjax', (p) => !p.includes(`${sep}sre${sep}`) && !p.endsWith(`${sep}sre`)],
  ['node_modules/@mathjax/mathjax-newcm-font', 'vendor/@mathjax/mathjax-newcm-font', (p) => !/(chtml|cjs|mjs|examples|tsconfig|def)/.test(p.split('mathjax-newcm-font')[1] ?? '')],
  ['node_modules/@mathjax/mathjax-mhchem-font-extension', 'vendor/@mathjax/mathjax-mhchem-font-extension', (p) => !/(chtml|cjs|mjs|examples|tsconfig|def)/.test(p.split('font-extension')[1] ?? '')],
]

function vendor(): Plugin {
  return {
    name: 'blattwerk-vendor',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = decodeURIComponent((req.url ?? '').split('?')[0])
        for (const [from, to] of VENDOR) {
          if (!url.startsWith('/' + to + '/')) continue
          const file = resolve(from, url.slice(to.length + 2))
          if (!file.startsWith(resolve(from)) || !existsSync(file)) break
          res.setHeader('Content-Type', 'text/javascript')
          createReadStream(file).pipe(res)
          return
        }
        next()
      })
    },
    closeBundle() {
      for (const [from, to, keep] of VENDOR) cpSync(from, join('out/renderer', to), { recursive: true, filter: (p) => keep(p) })
    },
  }
}

// renderer only; main and preload are built by scripts/build.mjs
export default defineConfig({
  root: 'src/renderer',
  base: './',
  build: {
    outDir: '../../out/renderer',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        index: resolve(import.meta.dirname, 'src/renderer/index.html'),
        prefs: resolve(import.meta.dirname, 'src/renderer/prefs.html'),
      },
    },
  },
  plugins: [vendor()],
})
