# pspt-devtools

Lightweight, **development-only** Nuxt DevTools module.

Includes:
- **Pointer Inspector** (`Alt+Shift+C`) — click any native HTML/SVG element to jump straight to its exact `file:line:col` in VS Code, Cursor, Windsurf, Zed, WebStorm, or Sublime.
- **Performance** — Core Web Vitals (LCP, FCP, TTFB, CLS) + slowest requests.
- **SEO** — Google search preview, OG card, and head tags.
- **Security** — On-demand automated scan (XSS sinks, CSRF tokens, security headers, cookies, `_blank` links, mixed content).
- **Pinia** — Inspect, edit, and reset reactive stores live (if `@pinia/nuxt` is installed).

## Install (Dev Only)

```bash
bun add -d github:<your-username>/pspt-devtools
```

## Setup

Register it strictly under `$development` in `nuxt.config.ts` so SIT, UAT, and production builds do not load or bundle it:

```ts
export default defineNuxtConfig({
  $development: {
    modules: ['pspt-devtools'],
  },
})
```
