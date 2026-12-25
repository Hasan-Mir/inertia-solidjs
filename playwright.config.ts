import { defineConfig, devices } from '@playwright/test'

declare const process: {
  argv: string[]
  env: {
    BROWSER?: 'chromium' | 'webkit' | 'firefox'
    CI?: boolean
    PACKAGE?: 'solid'
    SSR?: 'true'
  }
  platform: string
}

// Keep PACKAGE='solid' set so upstream E2E specs with adapter-specific guards execute for Solid.
process.env.PACKAGE = 'solid'

const runsInCI = !!process.env.CI
const runsOnMac = process.platform === 'darwin'
const ssrEnabled = process.env.SSR === 'true'

const port = 13721
const ssrAutoPort = 13722
const url = `http://localhost:${port}`

const projects = [
  {
    name: 'chromium',
    use: { ...devices['Desktop Chrome'] },
  },
  {
    name: 'webkit',
    use: { ...devices['Desktop Safari'] },
    // WebKit runs on slower macOS runners with fewer workers, so it needs a longer budget
    timeout: 15 * 1000,
  },
  {
    name: 'firefox',
    use: { ...devices['Desktop Firefox'] },
  },
]

const buildCommand = 'pnpm --filter inertia-solidjs-test-app build'
const buildSSRCommand = 'pnpm --filter inertia-solidjs-test-app build:ssr'
const buildSSRAutoCommand = 'pnpm --filter inertia-solidjs-test-app build:ssr-auto'
const serveCommand = 'cd e2e/app && PACKAGE=solid pnpm serve'

const webServerConfig = ssrEnabled
  ? [
      {
        command: `${buildCommand} && ${buildSSRCommand} && node test-app/dist/ssr.js`,
        url: 'http://localhost:13714/health',
        reuseExistingServer: !runsInCI,
      },
      {
        command: `${buildSSRAutoCommand} && node test-app/dist/ssr-auto.js`,
        url: `http://localhost:${ssrAutoPort}/health`,
        reuseExistingServer: !runsInCI,
      },
      {
        command: serveCommand,
        url,
        reuseExistingServer: !runsInCI,
      },
    ]
  : {
      command: `${buildCommand} && ${serveCommand}`,
      url,
      reuseExistingServer: !runsInCI,
    }

export default defineConfig({
  testDir: './e2e',
  /* Only run SSR tests when SSR=true, otherwise exclude them */
  ...(ssrEnabled ? { testMatch: 'ssr.spec.ts' } : { testIgnore: 'ssr.spec.ts' }),
  fullyParallel: true,
  forbidOnly: !!runsInCI,
  retries: runsInCI ? 2 : 0,
  /* The GitHub Action runner has 4 cores on Ubuntu and 3 cores on macOS; leave one core for the server */
  workers: runsInCI ? (runsOnMac ? 2 : 3) : undefined,
  use: {
    baseURL: url,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  timeout: 5 * 1000,
  projects,
  webServer: webServerConfig,
})
