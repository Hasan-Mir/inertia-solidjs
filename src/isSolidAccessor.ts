import { createMemo, createRoot } from 'solid-js'

// Extract Solid 2.0's internal `$REFRESH` brand symbol once from a detached memo getter
// so client detection survives production minification without relying on `fn.name`.
// On SSR (`--conditions=node`), only non-sync `createMemo` and derived `createSignal(fn)`
// carry `$REFRESH`; synchronous control-flow accessors (`<Show>`, `<For>`, `<Switch>`,
// `<Repeat>`, `<Loading>`, `<Errored>`, `children()`) return `createSyncMemo` thunks that
// evaluate synchronously in the active owner scope. Tracked upstream in solidjs/solid#5378
// and locked down by client/SSR unit tests.
const SOLID_REFRESH_SYMBOL: symbol | undefined = createRoot((dispose) => {
  const getter = createMemo(() => 0)
  const sym = Object.getOwnPropertySymbols(getter).find((s) => s.description === 'refresh')
  dispose()
  return sym
})

/**
 * Distinguishes SolidJS 2.0 internal reactive accessors (all client signals,
 * memos, `children()`, and control-flow accessors such as `<Show>`, `<For>`,
 * `<Switch>`, `<Repeat>`, `<Loading>`, `<Errored>`, plus non-sync SSR
 * `createMemo` and derived `createSignal(fn)`) from user-supplied render
 * functions so slot/children/fallback helpers invoke user callbacks (including
 * 0-arg, default-parameter, and rest-parameter callbacks) without eagerly
 * unwrapping reactive DOM accessors.
 */
export function isSolidAccessor(value: unknown): value is () => unknown {
  if (typeof value !== 'function') {
    return false
  }

  return SOLID_REFRESH_SYMBOL !== undefined && SOLID_REFRESH_SYMBOL in value
}
