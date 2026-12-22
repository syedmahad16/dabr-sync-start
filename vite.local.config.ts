// Local testing without the Cloudflare runtime: npx vite dev --config vite.local.config.ts
// Loads every variable from .env into process.env so the server functions can read them.
import { defineConfig, loadEnv } from 'vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig(({ mode }) => {
  Object.assign(process.env, loadEnv(mode, process.cwd(), ''))
  return {
    plugins: [tanstackStart(), viteReact(), tailwindcss()],
    resolve: { alias: { '@': '/src' } },
  }
})
