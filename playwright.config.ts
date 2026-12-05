import { defineConfig } from '@playwright/test'

/**
 * Smoke tests run against a real Vite dev server on their own port, at phone
 * size, so they exercise the same layout the app ships with on Android.
 */

// PLAYWRIGHT_CHROMIUM_PATH runs the suite against a Chromium that is not
// Playwright's own download, for machines missing the libraries it needs.
const browserPath = process.env.PLAYWRIGHT_CHROMIUM_PATH

export default defineConfig({
  testDir: './tests',
  timeout: 90_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:3100',
    viewport: { width: 390, height: 844 },
    trace: 'retain-on-failure',
    launchOptions: browserPath
      ? {
          executablePath: browserPath,
          args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=swiftshader'],
        }
      : undefined,
  },
  webServer: {
    // --bypass-lock lets the suite run beside a dev server that is already open.
    command: 'npm run dev -- --port 3100 --strictPort --bypass-lock',
    url: 'http://127.0.0.1:3100',
    reuseExistingServer: true,
    timeout: 60_000,
  },
})
