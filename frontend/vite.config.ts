import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // In development the React app runs on :5173 and forwards /api to FastAPI.
    proxy: { '/api': { target: 'http://127.0.0.1:8000', timeout: 600_000, proxyTimeout: 600_000 } },
  },
})
