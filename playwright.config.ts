import { defineConfig } from '@playwright/test'

/**
 * Smoke tests run against a real Vite dev server on their own port, at phone
 * size, so they exercise the same layout the app ships with on Android.
 */

export default defineConfig({
  testDir: './tests',
  // The heaviest tests run 60-80 s locally (drags, typed edits, camera
  // settles). The shared runner is slower, so the cap leaves room for it.
  timeout: 300_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:3100',
    viewport: { width: 390, height: 844 },
    trace: 'retain-on-failure',
  },
  webServer: {
    // --bypass-lock lets the suite run beside a dev server that is already open.
    command: 'npm run dev -- --port 3100 --strictPort --bypass-lock',
    url: 'http://127.0.0.1:3100',
    reuseExistingServer: true,
    timeout: 60_000,
  },
})
