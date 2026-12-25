#!/usr/bin/env node
/**
 * Cross-platform (Windows / macOS / Linux) full verification runner for inertia-solidjs.
 *
 * Usage (from repository root — works in PowerShell, CMD, Git Bash, WSL, macOS, Linux):
 *   pnpm verify                   # Full verification (build, unit/SSR, type-checks, lint, format, es2022, E2E CSR+SSR on Chromium)
 *   pnpm verify:fast              # Skip Playwright E2E tests (quick check)
 *   node verify.mjs --all-browsers # Run Playwright E2E across all configured browsers
 *   node verify.mjs --no-diff      # Skip saving git diff in 00-git-diff.txt
 */

import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import zlib from 'node:zlib'

const __filename = fileURLToPath(import.meta.url)
const ROOT = path.dirname(__filename)
const IS_WIN = process.platform === 'win32'
const PNPM = IS_WIN ? 'pnpm.cmd' : 'pnpm'
const NODE = process.execPath

const args = new Set(process.argv.slice(2))
const SKIP_E2E = args.has('--fast') || args.has('--skip-e2e')
const ALL_BROWSERS = args.has('--all-browsers')
const INCLUDE_DIFF = !args.has('--no-diff')

const activeChildren = new Set()

function stripAnsi(str) {
  // eslint-disable-next-line no-control-regex
  return str.replace(/\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])/g, '')
}

function formatTimestamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0')
  return (
    [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-') +
    '_' +
    [pad(date.getHours()), pad(date.getMinutes()), pad(date.getSeconds())].join('-')
  )
}

function formatDuration(ms) {
  if (ms < 1000) return `${ms}ms`
  return `${(ms / 1000).toFixed(1)}s`
}

function killProcessTree(child) {
  if (!child || child.exitCode !== null || child.killed) return Promise.resolve()
  return new Promise((resolve) => {
    let settled = false
    let timer
    const done = () => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      child.off('exit', done)
      activeChildren.delete(child)
      resolve()
    }
    child.once('exit', done)

    if (IS_WIN) {
      spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
        stdio: 'ignore',
      })
      timer = setTimeout(done, 500)
    } else {
      try {
        process.kill(-child.pid, 'SIGTERM')
      } catch {
        try {
          child.kill('SIGTERM')
        } catch {
          // ignore
        }
      }
      timer = setTimeout(() => {
        if (child.exitCode === null) {
          try {
            process.kill(-child.pid, 'SIGKILL')
          } catch {
            try {
              child.kill('SIGKILL')
            } catch {
              // ignore
            }
          }
        }
        done()
      }, 2000)
    }
  })
}

async function cleanupAllChildren() {
  const children = [...activeChildren]
  await Promise.all(children.map((c) => killProcessTree(c)))
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    console.error(`\nReceived ${signal}, stopping background processes...`)
    await cleanupAllChildren()
    process.exit(130)
  })
}

function runCommand(cmd, cmdArgs, options = {}) {
  const { cwd = ROOT, env = process.env, streamToConsole = false } = options

  return new Promise((resolve) => {
    const start = Date.now()
    const chunks = []
    const isWinCmd = IS_WIN && (cmd.endsWith('.cmd') || cmd.endsWith('.bat'))
    const spawnCmd = isWinCmd ? 'cmd.exe' : cmd
    const spawnArgs = isWinCmd ? ['/d', '/s', '/c', cmd, ...cmdArgs] : cmdArgs

    const child = spawn(spawnCmd, spawnArgs, {
      cwd,
      env,
      // Create a dedicated process group on POSIX so killProcessTree(-pid) terminates
      // spawned Vitest/Playwright workers cleanly on SIGINT/SIGTERM.
      detached: !IS_WIN,
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    })

    activeChildren.add(child)

    const onData = (chunk) => {
      chunks.push(chunk)
      if (streamToConsole) {
        process.stdout.write(chunk)
      }
    }

    child.stdout.on('data', onData)
    child.stderr.on('data', onData)

    child.on('error', (err) => {
      activeChildren.delete(child)
      chunks.push(Buffer.from(`\n[spawn error] ${err.message}\n`))
      resolve({
        code: 1,
        durationMs: Date.now() - start,
        output: stripAnsi(Buffer.concat(chunks).toString('utf8')),
      })
    })

    child.on('close', (code) => {
      activeChildren.delete(child)
      resolve({
        code: code ?? 1,
        durationMs: Date.now() - start,
        output: stripAnsi(Buffer.concat(chunks).toString('utf8')),
      })
    })
  })
}

function isHostPortOpen(port, host) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ port, host })
    socket.setTimeout(500)
    socket.once('connect', () => {
      socket.destroy()
      resolve(true)
    })
    socket.once('error', () => resolve(false))
    socket.once('timeout', () => {
      socket.destroy()
      resolve(false)
    })
  })
}

async function isPortOpen(port) {
  // Check both IPv4 and IPv6 loopback so IPv6-only listeners on localhost are detected.
  const [v4, v6] = await Promise.all([isHostPortOpen(port, '127.0.0.1'), isHostPortOpen(port, '::1')])
  return v4 || v6
}

function httpReady(url) {
  return new Promise((resolve) => {
    const req = http.get(url, { timeout: 1000 }, (res) => {
      res.resume()
      resolve(res.statusCode >= 200 && res.statusCode < 500)
    })
    req.on('error', () => resolve(false))
    req.on('timeout', () => {
      req.destroy()
      resolve(false)
    })
  })
}

async function waitForUrl(url, child, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Server process exited early with code ${child.exitCode} while waiting for ${url}`)
    }
    if (await httpReady(url)) return
    await new Promise((r) => setTimeout(r, 250))
  }
  throw new Error(`Timed out after ${timeoutMs}ms waiting for ${url}`)
}

function startBackgroundServer(label, cmd, cmdArgs, options = {}) {
  const { cwd = ROOT, env = process.env } = options
  const logChunks = []
  const child = spawn(cmd, cmdArgs, {
    cwd,
    env,
    detached: !IS_WIN,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  })
  activeChildren.add(child)

  const record = (prefix) => (chunk) => {
    logChunks.push(Buffer.from(`[${label}:${prefix}] `))
    logChunks.push(chunk)
  }
  child.stdout.on('data', record('stdout'))
  child.stderr.on('data', record('stderr'))
  child.on('error', (err) => {
    logChunks.push(Buffer.from(`[${label}:error] ${err.message}\n`))
  })

  return {
    child,
    getLogs: () => stripAnsi(Buffer.concat(logChunks).toString('utf8')),
  }
}

async function buildAdapterWindowsSafe() {
  const logs = []
  const start = Date.now()

  for (const dirName of ['types', 'dist']) {
    const target = path.join(ROOT, dirName)
    fs.rmSync(target, { recursive: true, force: true })
    logs.push(`$ rm -rf ${dirName} (done)\n`)
  }

  logs.push('$ node build.js\n')
  const b = await runCommand(NODE, ['build.js'], { cwd: ROOT })
  logs.push(b.output + '\n')
  if (b.code !== 0) {
    return { code: b.code, durationMs: Date.now() - start, output: logs.join('') }
  }

  logs.push('$ pnpm exec tsc\n')
  const t = await runCommand(PNPM, ['exec', 'tsc'], { cwd: ROOT })
  logs.push(t.output + '\n')
  return { code: t.code, durationMs: Date.now() - start, output: logs.join('') }
}

// ---------------------------------------------------------------------------
// Minimal pure-Node ZIP writer (Deflate via node:zlib, zero dependencies)
// ---------------------------------------------------------------------------
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    table[i] = c >>> 0
  }
  return table
})()

function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  }
  return (c ^ 0xffffffff) >>> 0
}

function createZipBuffer(entries) {
  const localParts = []
  const centralParts = []
  let offset = 0

  const now = new Date()
  const dosTime =
    ((now.getHours() & 0x1f) << 11) |
    ((now.getMinutes() & 0x3f) << 5) |
    ((now.getSeconds() >> 1) & 0x1f)
  const dosDate =
    (((Math.max(now.getFullYear(), 1980) - 1980) & 0x7f) << 9) |
    (((now.getMonth() + 1) & 0x0f) << 5) |
    (now.getDate() & 0x1f)

  for (const { name, content } of entries) {
    const nameBuf = Buffer.from(name.replace(/\\/g, '/'), 'utf8')
    const rawBuf = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8')
    const compressedBuf = zlib.deflateRawSync(rawBuf, { level: 6 })
    const crc = crc32(rawBuf)

    const localHeader = Buffer.alloc(30)
    localHeader.writeUInt32LE(0x04034b50, 0)
    localHeader.writeUInt16LE(20, 4)
    localHeader.writeUInt16LE(0x0800, 6) // UTF-8 filename flag
    localHeader.writeUInt16LE(8, 8) // Deflate
    localHeader.writeUInt16LE(dosTime, 10)
    localHeader.writeUInt16LE(dosDate, 12)
    localHeader.writeUInt32LE(crc, 14)
    localHeader.writeUInt32LE(compressedBuf.length, 18)
    localHeader.writeUInt32LE(rawBuf.length, 22)
    localHeader.writeUInt16LE(nameBuf.length, 26)
    localHeader.writeUInt16LE(0, 28)

    localParts.push(localHeader, nameBuf, compressedBuf)

    const centralHeader = Buffer.alloc(46)
    centralHeader.writeUInt32LE(0x02014b50, 0)
    centralHeader.writeUInt16LE(20, 4)
    centralHeader.writeUInt16LE(20, 6)
    centralHeader.writeUInt16LE(0x0800, 8)
    centralHeader.writeUInt16LE(8, 10)
    centralHeader.writeUInt16LE(dosTime, 12)
    centralHeader.writeUInt16LE(dosDate, 14)
    centralHeader.writeUInt32LE(crc, 16)
    centralHeader.writeUInt32LE(compressedBuf.length, 20)
    centralHeader.writeUInt32LE(rawBuf.length, 24)
    centralHeader.writeUInt16LE(nameBuf.length, 28)
    centralHeader.writeUInt16LE(0, 30)
    centralHeader.writeUInt16LE(0, 32)
    centralHeader.writeUInt16LE(0, 34)
    centralHeader.writeUInt16LE(0, 36)
    centralHeader.writeUInt32LE(0, 38)
    centralHeader.writeUInt32LE(offset, 42)

    centralParts.push(centralHeader, nameBuf)
    offset += localHeader.length + nameBuf.length + compressedBuf.length
  }

  const centralBuf = Buffer.concat(centralParts)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(0, 4)
  eocd.writeUInt16LE(0, 6)
  eocd.writeUInt16LE(entries.length, 8)
  eocd.writeUInt16LE(entries.length, 10)
  eocd.writeUInt32LE(centralBuf.length, 12)
  eocd.writeUInt32LE(offset, 16)
  eocd.writeUInt16LE(0, 20)

  return Buffer.concat([...localParts, centralBuf, eocd])
}

// ---------------------------------------------------------------------------
// Main verification pipeline
// ---------------------------------------------------------------------------
async function main() {
  if (!fs.existsSync(path.join(ROOT, 'package.json')) || !fs.existsSync(path.join(ROOT, 'src', 'index.ts'))) {
    console.error('Error: Run verify.mjs from the inertia-solidjs repository root directory.')
    process.exit(1)
  }

  const runStart = Date.now()
  const timestamp = formatTimestamp()
  const reportsRoot = path.join(ROOT, '.verify-reports')
  const runDir = path.join(reportsRoot, timestamp)
  fs.mkdirSync(runDir, { recursive: true })

  console.log(`\n=== inertia-solidjs Verification Runner (${timestamp}) ===`)
  console.log(
    `Platform: ${process.platform} | Node: ${process.version} | Mode: ${
      SKIP_E2E ? 'FAST (no E2E)' : ALL_BROWSERS ? 'FULL (all browsers)' : 'FULL (Chromium)'
    }\n`
  )

  const results = []
  const savedFiles = []

  async function runStep(fileName, title, fn) {
    process.stdout.write(`-> ${title} ... `)
    let res
    try {
      res = await fn()
    } catch (err) {
      res = {
        code: 1,
        durationMs: 0,
        output: `[unhandled error]\n${err?.stack || err}\n`,
      }
    }

    const status = res.code === 0 ? 'PASS' : 'FAIL'
    console.log(`${status} (${formatDuration(res.durationMs)})`)

    const header = [
      `Step: ${title}`,
      `Status: ${status}`,
      `Exit Code: ${res.code}`,
      `Duration: ${formatDuration(res.durationMs)}`,
      `Timestamp: ${new Date().toISOString()}`,
      '='.repeat(72),
      '',
    ].join('\n')

    const fullContent = header + (res.output || '(no output)\n')
    fs.writeFileSync(path.join(runDir, fileName), fullContent, 'utf8')
    savedFiles.push({ name: fileName, content: fullContent })
    results.push({ fileName, title, status, code: res.code, durationMs: res.durationMs })
    return res
  }

  // Optional git diff snapshot for debugging context (captures both staged and unstaged changes)
  if (INCLUDE_DIFF) {
    const gitStatus = await runCommand('git', ['status', '--short'])
    const hasHead = (await runCommand('git', ['rev-parse', '--verify', 'HEAD'])).code === 0
    const diffTarget = hasHead ? ['HEAD'] : []
    const gitDiffStat = await runCommand('git', ['diff', ...diffTarget, '--stat'])
    const gitDiff = await runCommand('git', ['diff', ...diffTarget])
    const diffContent =
      gitStatus.code === 0
        ? [
            '=== git status --short ===',
            gitStatus.output.trim() || '(clean)',
            '',
            `=== git diff${hasHead ? ' HEAD' : ''} --stat ===`,
            gitDiffStat.output.trim() || '(no diff)',
            '',
            `=== git diff${hasHead ? ' HEAD' : ''} ===`,
            gitDiff.output.trim() || '(no diff)',
            '',
          ].join('\n')
        : '(not a git repository)\n'
    fs.writeFileSync(path.join(runDir, '00-git-diff.txt'), diffContent, 'utf8')
    savedFiles.push({ name: '00-git-diff.txt', content: diffContent })
  }

  // 1. Build adapter (Windows-safe)
  await runStep('01-build.txt', 'Build inertia-solidjs', buildAdapterWindowsSafe)

  // 2. Unit + SSR Vitest
  await runStep('02-vitest.txt', 'Vitest unit & SSR tests', () =>
    runCommand(PNPM, ['exec', 'vitest', 'run'], { cwd: ROOT })
  )

  // 3-5. Type-checks
  await runStep('03-typecheck-adapter.txt', 'Type-check inertia-solidjs (src + tests)', async () => {
    const start = Date.now()
    const r1 = await runCommand(PNPM, ['exec', 'tsc', '--noEmit'], { cwd: ROOT })
    const r2 = await runCommand(PNPM, ['exec', 'tsc', '-p', 'tests/tsconfig.json', '--noEmit'], { cwd: ROOT })
    return {
      code: r1.code !== 0 ? r1.code : r2.code,
      durationMs: Date.now() - start,
      output: `$ tsc --noEmit\n${r1.output}\n$ tsc -p tests/tsconfig.json --noEmit\n${r2.output}`,
    }
  })

  await runStep('04-typecheck-test-app.txt', 'Type-check test-app', () =>
    runCommand(PNPM, ['exec', 'tsc', '--noEmit'], { cwd: path.join(ROOT, 'test-app') })
  )

  await runStep('05-typecheck-playground.txt', 'Type-check playground', () =>
    runCommand(PNPM, ['exec', 'tsc', '--noEmit'], { cwd: path.join(ROOT, 'playground') })
  )

  // 6-7. Lint & Format
  await runStep('06-lint-oxlint.txt', 'Oxlint (src + tests + playground + test-app)', async () => {
    const start = Date.now()
    const r1 = await runCommand(PNPM, ['exec', 'oxlint', 'src', 'tests', 'playground/resources/js'], { cwd: ROOT })
    const r2 = await runCommand(PNPM, ['run', 'lint'], { cwd: path.join(ROOT, 'test-app') })
    return {
      code: r1.code !== 0 ? r1.code : r2.code,
      durationMs: Date.now() - start,
      output: `$ oxlint src tests playground/resources/js\n${r1.output}\n$ oxlint test-app\n${r2.output}`,
    }
  })

  await runStep('07-format-oxfmt.txt', 'Oxfmt check (src + tests + test-app + playground)', () =>
    runCommand(PNPM, ['exec', 'oxfmt', '--check', 'src', 'tests', 'test-app', 'playground'], { cwd: ROOT })
  )

  // 8. ES2022 check (Windows-safe) + restore normal build
  await runStep('08-es2022-check.txt', 'ES2022 check + restore build', async () => {
    const start = Date.now()
    const logs = []

    logs.push('$ node build.js --with-deps\n')
    const b1 = await runCommand(NODE, ['build.js', '--with-deps'], { cwd: ROOT })
    logs.push(b1.output + '\n')

    let checkCode = b1.code
    if (b1.code === 0) {
      logs.push('$ es-check es2022 dist/index.js dist/echo.js --checkFeatures --module --noCache --verbose\n')
      const c = await runCommand(
        PNPM,
        [
          'exec',
          'es-check',
          'es2022',
          'dist/index.js',
          'dist/echo.js',
          '--checkFeatures',
          '--module',
          '--noCache',
          '--verbose',
        ],
        { cwd: ROOT }
      )
      logs.push(c.output + '\n')
      checkCode = c.code
    }

    // Always restore normal dist/ + types/ so E2E runs against the standard build
    logs.push('\n$ Restoring normal inertia-solidjs build...\n')
    const restore = await buildAdapterWindowsSafe()
    logs.push(restore.output + '\n')

    return {
      code: checkCode !== 0 ? checkCode : restore.code,
      durationMs: Date.now() - start,
      output: logs.join(''),
    }
  })

  // 9-11. Test-app builds + Playwright E2E (CSR & SSR)
  if (!SKIP_E2E) {
    const testAppBuild = await runStep('09-build-test-app.txt', 'Build test-app (CSR + SSR + SSR-auto)', async () => {
      const cwd = path.join(ROOT, 'test-app')
      const start = Date.now()
      const logs = []

      for (const script of ['build', 'build:ssr', 'build:ssr-auto']) {
        logs.push(`$ pnpm run ${script}\n`)
        const r = await runCommand(PNPM, ['run', script], { cwd })
        logs.push(r.output + '\n')
        if (r.code !== 0) {
          return { code: r.code, durationMs: Date.now() - start, output: logs.join('') }
        }
      }
      return { code: 0, durationMs: Date.now() - start, output: logs.join('') }
    })

    if (testAppBuild.code === 0) {
      // Cap local workers and allow 1 retry so Windows CPU contention does not trip 75ms/100ms E2E timing windows
      // while keeping `delete env.CI` intact for `reuseExistingServer: true`.
      const pwArgs = ALL_BROWSERS
        ? ['exec', 'playwright', 'test', '--workers=3', '--retries=1', '--reporter=list']
        : ['exec', 'playwright', 'test', '--project=chromium', '--workers=3', '--retries=1', '--reporter=list']

      // 10. E2E CSR
      await runStep(
        '10-e2e-csr.txt',
        `Playwright E2E CSR (${ALL_BROWSERS ? 'all browsers' : 'Chromium'})`,
        async () => {
          const start = Date.now()
          if (await isPortOpen(13721)) {
            return {
              code: 1,
              durationMs: Date.now() - start,
              output: 'Port 13721 is already in use. Close any running Inertia test server and retry.\n',
            }
          }

          const env = { ...process.env, PACKAGE: 'solid' }
          delete env.SSR
          delete env.CI

          const server = startBackgroundServer('app-server', NODE, ['server.js'], {
            cwd: path.join(ROOT, 'e2e', 'app'),
            env,
          })

          try {
            await waitForUrl('http://localhost:13721', server.child)
            const pw = await runCommand(PNPM, pwArgs, { cwd: ROOT, env })
            const serverLogs = server.getLogs().trim()
            return {
              code: pw.code,
              durationMs: Date.now() - start,
              output: pw.output + (serverLogs ? `\n\n--- app-server logs ---\n${serverLogs}\n` : ''),
            }
          } catch (err) {
            return {
              code: 1,
              durationMs: Date.now() - start,
              output: `Failed to start CSR E2E server: ${err.message}\n\n--- app-server logs ---\n${server.getLogs()}\n`,
            }
          } finally {
            await killProcessTree(server.child)
          }
        }
      )

      // 11. E2E SSR
      await runStep(
        '11-e2e-ssr.txt',
        `Playwright E2E SSR (${ALL_BROWSERS ? 'all browsers' : 'Chromium'})`,
        async () => {
          const start = Date.now()
          for (const port of [13714, 13721, 13722]) {
            if (await isPortOpen(port)) {
              return {
                code: 1,
                durationMs: Date.now() - start,
                output: `Port ${port} is already in use. Close any running Inertia SSR/test server and retry.\n`,
              }
            }
          }

          const env = { ...process.env, PACKAGE: 'solid', SSR: 'true' }
          delete env.CI

          const ssrServer = startBackgroundServer('ssr', NODE, ['test-app/dist/ssr.js'], {
            cwd: ROOT,
            env,
          })
          const ssrAutoServer = startBackgroundServer('ssr-auto', NODE, ['test-app/dist/ssr-auto.js'], {
            cwd: ROOT,
            env,
          })
          const appServer = startBackgroundServer('app-server', NODE, ['server.js'], {
            cwd: path.join(ROOT, 'e2e', 'app'),
            env,
          })

          try {
            await Promise.all([
              waitForUrl('http://localhost:13714/health', ssrServer.child),
              waitForUrl('http://localhost:13722/health', ssrAutoServer.child),
              waitForUrl('http://localhost:13721', appServer.child),
            ])
            const pw = await runCommand(PNPM, pwArgs, { cwd: ROOT, env })
            const extraLogs = [
              ssrServer.getLogs().trim() && `--- ssr logs ---\n${ssrServer.getLogs().trim()}`,
              ssrAutoServer.getLogs().trim() && `--- ssr-auto logs ---\n${ssrAutoServer.getLogs().trim()}`,
              appServer.getLogs().trim() && `--- app-server logs ---\n${appServer.getLogs().trim()}`,
            ]
              .filter(Boolean)
              .join('\n\n')

            return {
              code: pw.code,
              durationMs: Date.now() - start,
              output: pw.output + (extraLogs ? `\n\n${extraLogs}\n` : ''),
            }
          } catch (err) {
            return {
              code: 1,
              durationMs: Date.now() - start,
              output: [
                `Failed to start SSR E2E servers: ${err.message}`,
                `--- ssr logs ---\n${ssrServer.getLogs()}`,
                `--- ssr-auto logs ---\n${ssrAutoServer.getLogs()}`,
                `--- app-server logs ---\n${appServer.getLogs()}`,
              ].join('\n\n'),
            }
          } finally {
            await Promise.all([
              killProcessTree(ssrServer.child),
              killProcessTree(ssrAutoServer.child),
              killProcessTree(appServer.child),
            ])
          }
        }
      )
    }
  }

  // Build 00-summary.txt
  const gitBranchRes = await runCommand('git', ['rev-parse', '--abbrev-ref', 'HEAD'])
  const gitCommitRes = await runCommand('git', ['rev-parse', '--short', 'HEAD'])
  const gitInfo =
    gitBranchRes.code === 0 && gitCommitRes.code === 0
      ? `${gitBranchRes.output.trim()} @ ${gitCommitRes.output.trim()}`
      : '(not a git repository)'

  const pnpmRes = await runCommand(PNPM, ['--version'])
  const pnpmVer = pnpmRes.code === 0 ? `pnpm ${pnpmRes.output.trim()}` : '(pnpm not found)'

  const passedCount = results.filter((r) => r.status === 'PASS').length
  const failedSteps = results.filter((r) => r.status === 'FAIL')
  const totalDuration = Date.now() - runStart

  const summaryLines = [
    '========================================================================',
    '  inertia-solidjs Verification Summary',
    '========================================================================',
    `Timestamp:      ${new Date().toISOString()}`,
    `Platform:       ${process.platform} (${process.arch})`,
    `Node / pnpm:    ${process.version} / ${pnpmVer}`,
    `Git:            ${gitInfo}`,
    `Mode:           ${SKIP_E2E ? 'FAST (E2E skipped)' : ALL_BROWSERS ? 'FULL (all browsers)' : 'FULL (Chromium)'}`,
    `Total Duration: ${formatDuration(totalDuration)}`,
    `Result:         ${failedSteps.length === 0 ? 'ALL PASSED' : `${failedSteps.length} FAILED`} (${passedCount}/${results.length} passed)`,
    '',
    'Steps:',
    ...results.map(
      (r) =>
        `  [${r.status}] ${r.fileName.padEnd(28)} ${formatDuration(r.durationMs).padStart(7)}  ${r.title}`
    ),
    '',
  ]

  if (failedSteps.length > 0) {
    summaryLines.push('Failed log files to inspect first:')
    for (const f of failedSteps) {
      summaryLines.push(`  - ${f.fileName} (exit code ${f.code})`)
    }
    summaryLines.push('')
  }

  const summaryContent = summaryLines.join('\n')
  fs.writeFileSync(path.join(runDir, '00-summary.txt'), summaryContent, 'utf8')

  // Package everything into a ZIP
  const zipEntries = [{ name: '00-summary.txt', content: summaryContent }, ...savedFiles]
  const zipFileName = `inertia-solidjs-verify-report-${timestamp}.zip`
  const zipPath = path.join(reportsRoot, zipFileName)
  fs.writeFileSync(zipPath, createZipBuffer(zipEntries))

  console.log('\n' + summaryContent)
  console.log(`TXT folder: ${runDir}`)
  console.log(`ZIP report: ${zipPath}`)

  process.exit(failedSteps.length === 0 ? 0 : 1)
}

main().catch(async (err) => {
  console.error(err)
  await cleanupAllChildren()
  process.exit(1)
})
