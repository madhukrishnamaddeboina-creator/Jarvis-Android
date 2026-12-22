import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  build: {
    sourcemap: true, // external source maps, not inline
    outDir: 'dist',
    emptyOutDir: true,
  },
})
