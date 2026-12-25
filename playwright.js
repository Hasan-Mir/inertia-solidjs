#!/usr/bin/env node
import { spawn } from 'child_process'
import { createRequire } from 'module'

const require = createRequire(import.meta.url)
const playwrightCli = require.resolve('@playwright/test/cli')

// Parse arguments
const args = process.argv.slice(2)
const ssrIndex = args.indexOf('--ssr')
const env = {
  ...process.env,
  PACKAGE: process.env.PACKAGE ?? 'solid',
}

if (ssrIndex !== -1) {
  args.splice(ssrIndex, 1)
  env.SSR = 'true'
}

const webkitIndex = args.indexOf('--webkit')
const firefoxIndex = args.indexOf('--firefox')

// Replace --webkit or --firefox with --project <browser>
if (webkitIndex !== -1) {
  args.splice(webkitIndex, 1, '--project', 'webkit')
} else if (firefoxIndex !== -1) {
  args.splice(firefoxIndex, 1, '--project', 'firefox')
} else {
  // Default to chromium if no browser flag
  args.unshift('--project', 'chromium')
}

// Spawn Playwright's local CLI via the active Node binary so Windows does not
// fail with ENOENT on `npx` (.cmd) or emit Node 24's DEP0190 shell warning.
const playwright = spawn(process.execPath, [playwrightCli, 'test', ...args], {
  env,
  stdio: 'inherit',
})

playwright.on('close', (code) => {
  process.exit(code ?? 1)
})
