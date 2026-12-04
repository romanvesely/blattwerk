import { defineConfig } from '@playwright/test'
// Electron end-to-end tests; run through `npm run e2e` (headless sway, no visible window).
export default defineConfig({
  testDir: 'e2e',
  testMatch: '*.spec.ts',
  timeout: 30_000,
  workers: 1,
  reporter: 'list',
})
