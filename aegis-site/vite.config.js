import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  // Serve HarfBuzz as native ESM so its top-level await and relative WASM URL work in dev.
  optimizeDeps: { exclude: ['harfbuzzjs'] },
  build: {target: ['chrome98','edge98','safari16','firefox98']},
})
