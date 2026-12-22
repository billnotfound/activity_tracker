// Vite configuration for Vue 3 SPA.
//
// Development (pnpm dev):
//   - Dev server on port 5000 with HMR
//   - /api/* proxied to the backend; set VITE_API_PORT env var if not 32579.
//     e.g.: VITE_API_PORT=54431 pnpm dev
//
// Production (pnpm build):
//   - Output -> wwwroot/ (copied into Service publish dir)
//   - Writes deterministic content SHA-256 hash into both the JS bundle
//     (__APP_BUILD_HASH__) and wwwroot/build-manifest.json so stale browser
//     caches detect upgrades immediately and refresh cleanly.
//   - API calls go to same origin (apiBase = '')
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

const apiPort = process.env.VITE_API_PORT || '32579'
const rootDir = fileURLToPath(new URL('.', import.meta.url))

function computeSourceBuildHash() {
  const hash = createHash('sha256')
  const files = []

  const walk = (dir) => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry)
      const st = statSync(full)
      if (st.isDirectory()) walk(full)
      else if (st.isFile()) files.push(full)
    }
  }

  for (const extra of ['index.html', 'package.json']) {
    const p = resolve(rootDir, extra)
    try {
      if (statSync(p).isFile()) files.push(p)
    } catch {}
  }

  const srcDir = resolve(rootDir, 'src')
  try {
    if (statSync(srcDir).isDirectory()) walk(srcDir)
  } catch {}

  files.sort((a, b) => a.localeCompare(b))
  for (const file of files) {
    const rel = relative(rootDir, file).replace(/\\/g, '/')
    hash.update(rel)
    hash.update('\0')
    hash.update(readFileSync(file))
    hash.update('\0')
  }
  return hash.digest('hex').slice(0, 16)
}

const buildHash = computeSourceBuildHash()

function buildManifestPlugin(hash) {
  return {
    name: 'wta-build-manifest',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'build-manifest.json',
        source: JSON.stringify({
          hash,
          builtAt: new Date().toISOString(),
        }, null, 2),
      })
    },
  }
}

export default defineConfig({
  plugins: [vue(), buildManifestPlugin(buildHash)],
  define: {
    __APP_BUILD_HASH__: JSON.stringify(buildHash),
  },
  server: {
    port: 5000,
    proxy: {
      '/api': `http://localhost:${apiPort}`
    }
  },
  build: {
    outDir: 'wwwroot',
    emptyOutDir: true,
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return
          if (id.includes('echarts') || id.includes('zrender')) return 'vendor-echarts'
          if (id.includes('primevue') || id.includes('@primevue') || id.includes('@primeuix')) return 'vendor-primevue'
          if (id.includes('@lucide/vue')) return 'vendor-icons'
          if (id.includes('vue-router') || id.includes('/vue/') || id.includes('@vue/')) return 'vendor-vue'
        },
      },
    },
    // Drop console.* and debugger in production builds.
    // Dev server keeps them for debugging.
    esbuild: {
      drop: ['console', 'debugger'],
    },
  }
})
