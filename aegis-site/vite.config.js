import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  build: {target: ['chrome98','edge98','safari16','firefox98']},
})
