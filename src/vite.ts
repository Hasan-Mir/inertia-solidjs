/**
 * SolidJS 2.0 framework configuration for `@inertiajs/vite`.
 *
 * Upstream `@inertiajs/vite` only bundles built-in configurations for official
 * adapters (Vue, React, Svelte). Pass this config via `inertia({ frameworks: inertiaSolid })`
 * in `vite.config.ts` so the Vite plugin handles page resolution (`pages: './Pages'`)
 * and automatic SSR server bootstrapping for `inertia-solidjs`.
 */

import type { FrameworkConfig } from '@inertiajs/vite'

export const inertiaSolidFramework: FrameworkConfig = {
  // Package name matched in import statements by `@inertiajs/vite`
  package: 'inertia-solidjs',

  // Try `.tsx` before `.jsx` when resolving page components
  extensions: ['.tsx', '.jsx'],

  // SolidJS pages use `export default`
  extractDefault: true,

  // Awaited per render (not top-level await) so SSR bundles can also target CommonJS.
  // Uses `import.meta.env.PROD` to skip starting the standalone HTTP server in Vite dev mode.
  ssr: (configureCall, options) => `
import createServer from 'inertia-solidjs/server'
import { renderToString } from '@solidjs/web'

const renderPromise = ${configureCall}

// Logged here so it never goes unhandled, and reported again per render by the SSR server
renderPromise.catch((error) => console.error(error))

const renderPage = async (page) => {
  const render = await renderPromise

  return render(page, renderToString)
}

if (import.meta.env.PROD) {
  createServer(renderPage${options})
}

export default renderPage
`,
}

export default inertiaSolidFramework
