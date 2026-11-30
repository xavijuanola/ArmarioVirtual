import { defineConfig } from '@playwright/test'

const PORT = 4174

export default defineConfig({
  testDir: 'e2e',
  timeout: 120_000,
  use: {
    baseURL: `http://localhost:${PORT}`,
    channel: 'chrome', // system Google Chrome, no browser download
    viewport: { width: 390, height: 844 },
  },
  webServer: {
    command: `npm run build && npx vite preview --port ${PORT} --strictPort --bypass-lock`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
})
