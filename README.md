# Inertia.js SolidJS 2.0 Adapter (`inertia-solidjs`)

A community [SolidJS 2.0](https://www.solidjs.com/) adapter for [Inertia.js v3](https://inertiajs.com/), with full support for Inertia v3 features, fine-grained Solid 2.0 reactivity, SSR & hydration, `@inertiajs/vite` integration, Laravel Echo live props, and Laravel Boost AI guidelines.

> [!IMPORTANT]
> **Compatibility:** Requires **Inertia.js v3** (`@inertiajs/core ^3.12.0`) and **SolidJS 2.0** (`solid-js ^2.0.0`, `@solidjs/web ^2.0.0`, `@solidjs/vite-plugin ^3.0.0`).
> For SolidJS 1.x, use an adapter targeting `solid-js ^1.x`.

## Table of Contents

- 📦 [Installation](#installation)
- ⚡ [Vite Setup](#vite-setup)
- 🔷 [TypeScript Setup](#typescript-setup)
- 🚀 [Initialize the Inertia App](#initialize-the-inertia-app)
- 🧭 [SolidJS 2.0 Reactivity Rules](#solidjs-20-reactivity-rules)
- 🧩 [Pages & Layouts](#pages--layouts)
- 🏷️ [Title & Meta (`<Head>`)](#title--meta-head)
- 🔗 [Navigation (`<Link>` & `router`)](#navigation-link--router)
- 📝 [Forms (`<Form>` & `useForm`)](#forms-form--useform)
- 🌐 [HTTP Requests (`useHttp`)](#http-requests-usehttp)
- 📊 [Data & Props](#data--props)
- 📡 [Live Props & Laravel Echo](#live-props--laravel-echo)
- 🖥️ [Server-Side Rendering (SSR)](#server-side-rendering-ssr)
- 🤖 [AI Guidelines (Laravel Boost)](#ai-guidelines-laravel-boost)
- 🧪 [Development, Testing & Playground](#development-testing--playground)

---

## Installation

Install `inertia-solidjs` alongside SolidJS 2.0 and the Inertia Vite plugin:

```bash
# pnpm
pnpm add inertia-solidjs solid-js @solidjs/web
pnpm add -D @inertiajs/vite @solidjs/vite-plugin

# npm
npm install inertia-solidjs solid-js @solidjs/web
npm install -D @inertiajs/vite @solidjs/vite-plugin
```

If you use [Live Props](#live-props--laravel-echo) with Laravel Echo:

```bash
pnpm add laravel-echo pusher-js
```

## Vite Setup

Because `@inertiajs/vite` only bundles built-in framework configs for Vue, React, and Svelte, pass `inertiaSolid` from `inertia-solidjs/vite` to the `frameworks` option:

```ts
// vite.config.ts
import inertia from '@inertiajs/vite'
import solid from '@solidjs/vite-plugin'
import laravel from 'laravel-vite-plugin'
import inertiaSolid from 'inertia-solidjs/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [
    laravel({
      input: ['resources/css/app.css', 'resources/js/app.tsx'],
      refresh: true,
    }),
    inertia({
      frameworks: inertiaSolid,
    }),
    solid({ ssr: true }),
  ],
})
```

Registering `inertiaSolid` enables:

- **Zero-config page resolution** (`pages: './Pages'` shorthand or automatic `./Pages/**/*.{tsx,jsx}` discovery)
- **Automatic SSR dev server & production SSR bundling** using `inertia-solidjs/server` and `renderToString` from `@solidjs/web`

> [!TIP]
> Passing `frameworks: inertiaSolid` lets `@inertiajs/vite` handle both client page discovery and SSR bundling automatically, so you rarely need a manual `ssr.tsx` entrypoint.

## TypeScript Setup

Configure JSX for SolidJS 2.0 in `tsconfig.json` (note `jsxImportSource` is `@solidjs/web` in Solid 2.0):

```json
{
  "compilerOptions": {
    "jsx": "preserve",
    "jsxImportSource": "@solidjs/web",
    "moduleResolution": "bundler"
  }
}
```

Typed helpers and components are exported from `inertia-solidjs`:

```tsx
import {
  createInertiaApp,
  Form,
  useForm,
  useFormContext,
  usePage,
  type LayoutCallback,
  type ResolvedComponent,
} from 'inertia-solidjs'
```

- **Page props:** `const page = usePage<{ posts: { id: number; title: string }[] }>()`
- **Forms:** `const form = useForm<{ name: string; email: string }>({ name: '', email: '' })`
- **`<Form>` & context:** `<Form<UserForm> action="/users" method="post">` and `useFormContext<UserForm>()`
- **Layouts:** `const callback: LayoutCallback = (props) => [Layout, { title: props.auth.user?.name }]`

## Initialize the Inertia App

With `@inertiajs/vite` + `inertia-solidjs/vite`:

```tsx
// resources/js/app.tsx
import { createInertiaApp } from 'inertia-solidjs'

createInertiaApp()
```

### Customizing `createInertiaApp`

```tsx
import { createInertiaApp } from 'inertia-solidjs'
import Layout from './Components/Layout'
import { ThemeProvider } from './Components/ThemeProvider'

createInertiaApp({
  title: (title) => (title ? `${title} - My App` : 'My App'),
  pages: './Pages',
  layout: () => Layout,
  withApp(app) {
    return <ThemeProvider>{app()}</ThemeProvider>
  },
})
```

> [!TIP]
> `createInertiaApp` supports the same configuration options as the official Inertia v3 adapters (`progress`, `defaults`, `title`, `layout`, `withApp`). See the [Inertia Client-Side Setup docs](https://inertiajs.com/client-side-setup) for all available options.

### Manual Setup (Without `@inertiajs/vite`)

```tsx
import { createInertiaApp, type ResolvedComponent } from 'inertia-solidjs'
import { hydrate, render } from '@solidjs/web'

createInertiaApp({
  resolve: (name) => {
    const pages = import.meta.glob<ResolvedComponent>('./Pages/**/*.tsx')
    return pages[`./Pages/${name}.tsx`]()
  },
  setup({ el, App, props }) {
    if (el.hasAttribute('data-server-rendered')) {
      hydrate(() => <App {...props} />, el)
    } else {
      render(() => <App {...props} />, el)
    }
  },
})
```

---

## SolidJS 2.0 Reactivity Rules

> [!WARNING]
> **Coming from React?** Avoid destructuring reactive objects (`props`, `usePage()`, `useForm()`, `useHttp()`, or slot props) at the top of a component — doing so reads values once and silently breaks Solid's fine-grained reactivity.

Keep these Solid 2.0 idioms in mind when building Inertia pages:

1. **Never destructure reactive objects.** Do not destructure component `props`, `usePage()`, `useForm()`, `useHttp()`, `usePoll()`, `useProp()`, or `<Form>` / `<Deferred>` / `<WhenVisible>` / `<InfiniteScroll>` slot props. Read properties directly (`props.user.name`, `page.props.auth.user`, `form.data.email`, `form.processing`) inside JSX, `createMemo()`, or a split `createEffect(compute, apply)`.
2. **Stores preserve object identity across nested updates.** `page.props`, `page.props.errors`, `page.flash`, `form.data`, `form.errors`, `http.data`, and `http.errors` are Solid stores. In `createEffect`, track specific keys (`() => form.errors.email`) or a shallow copy (`() => ({ ...form.errors })`) rather than `() => form.errors`.
3. **Use Solid 2.0 APIs.** Import `render`, `hydrate`, `renderToString` from `@solidjs/web`; use split `createEffect(compute, apply)`, `onSettled`, `class={[...]}`, `<For keyed={false}>`, and `<Loading>` instead of removed Solid 1.x APIs (`solid-js/web`, `solid-js/store`, single-arg `createEffect`, `onMount`, `classList`, `<Index>`, `<Suspense>`).
4. **Keying `<For>` on page-prop arrays without `id`.** Page props reconcile by `'id'` by default. For arrays whose items do not have an `id` field, pass `keyed={(item) => item.slug}` or `keyed={false}` to preserve DOM identity across reloads.
5. **Use Inertia's `<Head>`, not `@solidjs/meta` or `useHead()`.** Inertia SSR and client-side head reconciliation only track `inertia-solidjs`'s `<Head>` component.
6. **Use Inertia's pending & optimistic APIs.** Solid's `isPending()`, `action()`, and `createOptimistic()` do not track Inertia visits; use `form.processing`, router events, and `router.optimistic()` / `form.optimistic()` / `<Form optimistic={...}>`.
7. **Prefer JSX fallbacks and explicit slot parameters.** Solid compiles JSX props as lazy getters, so prefer `fallback={<Loading />}` over `fallback={() => <Loading />}` on `<Deferred>`, `<WhenVisible>`, and `<WhenMounted>`. For render-prop slots (`<Form>`, `<Deferred>`, `<WhenVisible>`, `<InfiniteScroll>`), prefer an explicit parameter (`(slot) => ...`) over rest or default parameters so your callbacks stay aligned with Solid 2.0's arity contract (`fn.length > 0`).
8. **Arrow-function persistent layouts using `merge`/`omit`.** A bare 1-arg arrow-function layout (`Page.layout = MyLayout`) receives a dual callable/props proxy. If the layout passes `props` into Solid 2.0's `merge(..., props)` or `omit(props, ...)`, wrap it in an array (`Page.layout = [MyLayout]`) or declare it with `function` so it receives a plain-object props proxy.

---

## Pages & Layouts

### Pages

```tsx
import { Head } from 'inertia-solidjs'
import Layout from './Layout'

export default function Welcome(props: { user: { name: string } }) {
  return (
    <Layout>
      <Head title="Welcome" />
      <h1>Welcome</h1>
      <p>Hello {props.user.name}, welcome to your first Inertia app!</p>
    </Layout>
  )
}
```

### Persistent Layouts

Attach a `layout` property to your page component so layout state persists across visits:

```tsx
import Layout from './Layout'
import NestedLayout from './NestedLayout'

function Welcome(props: { user: { name: string } }) {
  return <p>Hello {props.user.name}</p>
}

// Single persistent layout
Welcome.layout = Layout

// Nested persistent layouts
Welcome.layout = [Layout, NestedLayout]

// Render-function layout (receives `h` render helper and reactive `page` element)
Welcome.layout = (h, page) => h(Layout, { title: 'Welcome' }, page)

// Dynamic layout callback (receives reactive page props)
Welcome.layout = (props) => [Layout, { title: props.user.name }]

export default Welcome
```

### Dynamic Layout Props (`setLayoutProps` & `resetLayoutProps`)

Update persistent layout props from any page component:

```tsx
import { resetLayoutProps, setLayoutProps } from 'inertia-solidjs'
import { onCleanup } from 'solid-js'

export default function Users() {
  setLayoutProps({ title: 'Users', showSidebar: true })
  onCleanup(() => resetLayoutProps())

  return <h1>Users</h1>
}
```

---

## Title & Meta (`<Head>`)

Use `<Head>` to manage `<title>` and `<head>` elements across CSR and SSR:

```tsx
import { Head } from 'inertia-solidjs'

// Shorthand title prop
<Head title="Dashboard" />

// Custom tags with deduplication via head-key
<Head>
  <title>About - My App</title>
  <meta head-key="description" name="description" content="About page description" />
  <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
</Head>
```

---

## Navigation (`<Link>` & `router`)

```tsx
import { Link, router } from 'inertia-solidjs'

<Link href="/users">Users</Link>
<Link href="/logout" method="post" as="button">Logout</Link>

// Prefetching (hover, click, mount, or array)
<Link href="/users" prefetch cacheFor="1m">Users</Link>
<Link href="/users" prefetch={['mount', 'hover']}>Users</Link>

// Programmatic visits
router.visit('/users')
router.reload({ only: ['users'] })
```

---

## Forms (`<Form>` & `useForm`)

### `<Form>` Component

For uncontrolled inputs inside `<Form>`, use `defaultValue` and `defaultChecked`. Read reactive state from the slot parameter without destructuring:

```tsx
import { Form } from 'inertia-solidjs'
import { Show } from 'solid-js'

export default function CreateUser() {
  return (
    <Form action="/users" method="post">
      {(form) => (
        <>
          <input type="text" name="name" defaultValue="John Doe" />
          <Show when={form.errors.name}>
            <div>{form.errors.name}</div>
          </Show>

          <input type="checkbox" name="subscribe" value="yes" defaultChecked />

          <button type="submit" disabled={form.processing}>
            {form.processing ? 'Creating...' : 'Create User'}
          </button>

          <Show when={form.wasSuccessful}>
            <div>User created successfully!</div>
          </Show>
        </>
      )}
    </Form>
  )
}
```

Nested child components inside `<Form>` can access the form controller via `useFormContext()`.

### `useForm` Helper

Keep the returned `form` object intact (do not destructure reactive fields). Use `onInput` for live text inputs and `onChange` for checkboxes, selects, and file inputs:

```tsx
import { useForm } from 'inertia-solidjs'
import { Show } from 'solid-js'

export default function Login() {
  const form = useForm({
    email: '',
    password: '',
    remember: false,
  })

  function submit(e: SubmitEvent) {
    e.preventDefault()
    form.post('/login')
  }

  return (
    <form onSubmit={submit}>
      <input
        type="email"
        value={form.data.email}
        onInput={(e) => form.setData('email', e.currentTarget.value)}
      />
      <Show when={form.errors.email}>
        <div>{form.errors.email}</div>
      </Show>

      <input
        type="checkbox"
        checked={form.data.remember}
        onChange={(e) => form.setData('remember', e.currentTarget.checked)}
      />

      <button type="submit" disabled={form.processing}>Login</button>
    </form>
  )
}
```

`form.setData()` supports key-value updates (`form.setData('user.name', 'Jane')`), object replacement (`form.setData({ ... })`), and Solid 2.0-style block draft mutators:

```ts
// Mutate draft directly (use a block body `{ ... }` so it returns void)
form.setData((draft) => {
  draft.email = 'jane@example.com'
})
```

> [!TIP]
> Always use a block body `{ ... }` when mutating `draft` in place. Returning a value from the callback replaces the form data object instead.

---

## HTTP Requests (`useHttp`)

Make standalone JSON/API requests outside Inertia page visits with the same reactive form ergonomics:

```tsx
import { useHttp } from 'inertia-solidjs'
import { Show } from 'solid-js'

export default function Search() {
  const http = useHttp({ query: '' })

  function search(e: InputEvent & { currentTarget: HTMLInputElement }) {
    http.setData('query', e.currentTarget.value)
    http.get('/api/search', {
      onSuccess: (response) => console.log(response),
    })
  }

  return (
    <>
      <input value={http.data.query} onInput={search} />
      <Show when={http.processing}>
        <div>Searching...</div>
      </Show>
    </>
  )
}
```

Chain `.withAllErrors()` to receive arrays of all validation messages per field.

---

## Data & Props

### Shared Data & Flash Data (`usePage`)

```tsx
import { usePage } from 'inertia-solidjs'
import { Show } from 'solid-js'

export default function Header() {
  const page = usePage<{ auth: { user: { name: string } | null } }>()

  return (
    <header>
      <span>{page.props.auth.user?.name}</span>
      <Show when={page.flash.toast}>
        <div role="status">{String(page.flash.toast)}</div>
      </Show>
    </header>
  )
}
```

### Reactive Prop Helper (`useProp`)

```tsx
import { useProp } from 'inertia-solidjs'

export default function Order() {
  const order = useProp<{ status: string }>('order')

  return <div class={{ 'opacity-50': order.loading }}>{order.value?.status}</div>
}
```

### Deferred Props (`<Deferred>`)

```tsx
import { Deferred, router } from 'inertia-solidjs'
import { For } from 'solid-js'

<Deferred
  data="permissions"
  fallback={<div>Loading...</div>}
  rescue={(slot) => (
    <button disabled={slot.reloading} onClick={() => router.reload({ only: ['permissions'] })}>
      Retry
    </button>
  )}
>
  {(slot) => (
    <div class={{ 'opacity-50': slot.reloading }}>
      <For each={props.permissions}>{(item) => <div>{item.name}</div>}</For>
    </div>
  )}
</Deferred>
```

### Load When Visible (`<WhenVisible>`)

```tsx
import { WhenVisible } from 'inertia-solidjs'

<WhenVisible data="permissions" buffer={500} fallback={<div>Loading...</div>}>
  <PermissionsList />
</WhenVisible>
```

### Infinite Scroll (`<InfiniteScroll>`)

> [!NOTE]
> `startElement`, `endElement`, and `itemsElement` accept a CSS selector string, an `HTMLElement`, or a getter function `() => el`. Because Solid refs are plain `let` variables or signals assigned when the DOM mounts, pass a getter function such as `() => tableBody`.

```tsx
import { InfiniteScroll } from 'inertia-solidjs'
import { For } from 'solid-js'

export default function Users(props: { users: { data: Array<{ id: number; name: string }> } }) {
  return (
    <InfiniteScroll data="users">
      <For each={props.users.data}>{(user) => <div>{user.name}</div>}</For>
    </InfiniteScroll>
  )
}
```

### Polling (`usePoll`) & Prefetching (`usePrefetch`)

```tsx
import { usePoll } from 'inertia-solidjs'
import { Show } from 'solid-js'

export default function Dashboard() {
  const poll = usePoll(2000, {}, { background: 'pause' })

  return (
    <Show when={poll.polling} fallback={<button onClick={poll.start}>Resume</button>}>
      <button onClick={poll.stop}>Pause</button>
    </Show>
  )
}
```

### Remembering Local State (`useRemember`)

`useRemember(initialState, key)` returns a Solid signal tuple `[state, setState]`. When deriving initial values or keys from `props`, wrap them in `untrack(...)`:

```tsx
import { useRemember } from 'inertia-solidjs'
import { untrack } from 'solid-js'

export default function EditUser(props: { user: { id: number; first_name: string } }) {
  const [formState, setFormState] = useRemember(
    untrack(() => ({ first_name: props.user.first_name })),
    untrack(() => `Users/Edit:${props.user.id}`),
  )

  return (
    <input
      value={formState().first_name}
      onInput={(e) => setFormState({ first_name: e.currentTarget.value })}
    />
  )
}
```

> [!NOTE]
> Avoid calling `useRemember()` inside persistent layouts when expecting back/forward history restoration; persistent layouts stay mounted across visits, so use standard signals or stores instead.

### Optimistic Updates

```tsx
import { router } from 'inertia-solidjs'

router
  .optimistic((props) => ({
    post: { ...props.post, likes: props.post.likes + 1 },
  }))
  .post(`/posts/${post.id}/like`)
```

Also supported via `form.optimistic(...)`, `http.optimistic(...)`, and `<Form optimistic={...}>`.

---

## Live Props & Laravel Echo

Import `configureEcho` and `echo` from `inertia-solidjs/echo`:

```ts
import { createInertiaApp } from 'inertia-solidjs'
import { configureEcho, echo } from 'inertia-solidjs/echo'
import Echo from 'laravel-echo'

configureEcho(
  new Echo({
    broadcaster: 'reverb',
    // ...
  }),
)

createInertiaApp({
  live: echo(),
})
```

You can also pass a lazy resolver `configureEcho(() => echoInstance)` or `echo({ resolve: () => window.Echo })`.

---

## Server-Side Rendering (SSR)

Inertia SSR requires **Node.js 22+**.

### Automatic SSR (Recommended)

When `inertia({ frameworks: inertiaSolid })` and `solid({ ssr: true })` are configured in `vite.config.ts`, update the `build` script in `package.json` to emit both client and SSR bundles:

```diff
  "scripts": {
    "dev": "vite",
-   "build": "vite build"
+   "build": "vite build && vite build --ssr"
  }
```

> [!TIP]
> For deployment, server startup (`php artisan inertia:start-ssr`), and production caching, see the [Inertia Server-Side Rendering docs](https://inertiajs.com/server-side-rendering).

### Manual SSR Entrypoint

```tsx
// resources/js/ssr.tsx
import { createInertiaApp, type ResolvedComponent } from 'inertia-solidjs'
import createServer from 'inertia-solidjs/server'
import { renderToString } from '@solidjs/web'

createServer((page) =>
  createInertiaApp({
    page,
    render: renderToString,
    resolve: (name) => {
      const pages = import.meta.glob<ResolvedComponent>('./Pages/**/*.tsx', { eager: true })
      return pages[`./Pages/${name}.tsx`]
    },
    setup:
      ({ App, props }) =>
      () => <App {...props} />,
  }),
)
```

### Browser-Only Content (`<WhenMounted>`)

Wrap components that require browser APIs (`window`, `document`, `localStorage`, canvas charts) in `<WhenMounted>`. It renders `fallback` during SSR and initial hydration, then renders children after mount:

```tsx
import { WhenMounted } from 'inertia-solidjs'
import Chart from '@/Components/Chart'

export default function Dashboard() {
  return (
    <WhenMounted fallback={<div>Loading chart...</div>}>
      <Chart />
    </WhenMounted>
  )
}
```

> [!NOTE]
> Inertia SSR uses synchronous `renderToString`. Rely on Inertia's `resolve` callback for code splitting rather than Solid `lazy()`, wrap async `createMemo` reads in `<Loading>`, and guard browser-only components with `<WhenMounted>`.

---

## AI Guidelines (Laravel Boost)

This package ships [Laravel Boost](https://laravel.com/docs/boost) guidelines and the `inertia-solid-development` skill under `resources/boost/`. Running `php artisan boost:install` or `php artisan boost:update --discover` in a Laravel project with `inertia-solidjs` installed discovers them automatically.

---

## Development, Testing & Playground

This repository is a pnpm workspace containing:

- `src/` — The `inertia-solidjs` adapter (`index`, `server`, `echo`, `vite`)
- `tests/` — Vitest client & SSR unit tests
- `test-app/` — Minimal unstyled SolidJS 2.0 app for Playwright E2E tests
- `e2e/` — Full Inertia v3 Playwright E2E + SSR test suite and Express test server (`e2e/app/`)
- `playground/` — Full styled Laravel + Inertia v3 + SolidJS 2.0 playground app (Users, DataTable, Chat, Form, PhotoGrid, Optimistic, Poll, SsrDebug)

### Common Commands

```bash
# Install workspace dependencies
pnpm install

# Build adapter (dist/ + types/)
pnpm build

# Unit & SSR tests (Vitest)
pnpm test
pnpm test:unit
pnpm test:unit:ssr

# Type-checking, linting, formatting, ES2022 target verification
pnpm type-check:all
pnpm lint
pnpm format:check
pnpm es2022-check

# Playwright E2E tests (CSR & SSR)
pnpm exec playwright install chromium
pnpm test:e2e
pnpm test:e2e:ssr

# Run the Laravel + SolidJS 2.0 playground (requires PHP & Composer)
pnpm playground
```

## License

MIT — see [LICENSE](./LICENSE).
