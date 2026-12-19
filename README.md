# pspt-devtools

Lightweight, **local-development-only** Nuxt DevTools module.

Built to stay strictly out of CI, SIT, UAT, and production—guarded at build time (`index.ts`), on the server (`runtime/server/*.mjs`), and in the browser (`plugin.client.ts`).

## Features

- **Pointer Inspector** (`Alt+Shift+C`) — click any native HTML/SVG element to jump directly to its exact `file:line:col` in VS Code, Cursor, Windsurf, Zed, WebStorm, or Sublime.
- **Performance** — Core Web Vitals (LCP, FCP, TTFB, CLS) + slowest requests.
- **SEO** — Live Google search preview, Open Graph card, and head tags.
- **Security** — On-demand automated scan (XSS sinks, CSRF form tokens, HTTP security headers, JS-readable cookies, unsafe `target="_blank"` links, and mixed content). Runs only when you click **Start Security Scan**.
- **Pinia** — Inspect, edit, and reset reactive stores live (when `@pinia/nuxt` is installed).

## Install & Setup

### Option 1: One-command setup (recommended)

Installs as a `devDependency` and automatically adds the `$development` config to `nuxt.config.ts`:

```bash
bun add -d github:<your-username>/pspt-devtools && bunx pspt-devtools
```

### Option 2: Manual setup

```bash
bun add -d github:<your-username>/pspt-devtools
```

Then register it strictly under `$development` in `nuxt.config.ts`:

```ts
export default defineNuxtConfig({
  $development: {
    modules: ['pspt-devtools'],
  },
})
```

### Option 3: Without editing `nuxt.config.ts`

Create a gitignored `modules/pspt-devtools.ts` file inside your Nuxt project:

```ts
export { default } from 'pspt-devtools'
```

## Updating

To pull the latest changes into a project:

```bash
bun update pspt-devtools
```

## Why `$development`?  Keeping `pspt-devtools` under `$development` in `nuxt.config.ts` ensures Nuxt skips importing it during `nuxt build` or when CI/production runs `bun install --production` (where `devDependencies` aren't installed).

## Local-Only Safety

Even if `$development` is forgotten, `pspt-devtools` enforces local-only execution at three layers:

1. **Module (`index.ts`)** — exits early when `!nuxt.options.dev`, `process.env.CI` is set, or `process.env.NODE_ENV === 'production'`.
2. **Server (`runtime/server/*.mjs`)** — returns `404`/`403` unless `import.meta.dev` is true and the request originates from loopback/`localhost`.
3. **Client (`runtime/app/plugin.client.ts`)** — only mounts on `localhost`, `127.0.0.1`, `[::1]`, or `*.local`.
