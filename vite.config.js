import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Le front parle au petit serveur de voix (server/index.js) via /api.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': 'http://127.0.0.1:8787',
    },
  },
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.{js,jsx}'],
    restoreMocks: true,
    setupFiles: ['tests/setup.js'],
    coverage: {
      provider: 'v8',
      reporter: ['text-summary', 'lcov'],
      // tout le code JS du dépôt analysé par Sonar (hors tests et fixtures)
      include: ['src/**/*.{js,jsx}', 'server/**/*.js', 'blender/**/*.mjs', 'docs/**/*.mjs', '.claude/skills/*/scripts/**/*.mjs', '.claude/hooks/**/*.mjs'],
    },
  },
})
