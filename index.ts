import {
  addPlugin,
  addServerHandler,
  addVitePlugin,
  createResolver,
  defineNuxtModule,
} from '@nuxt/kit'
import { DEVTOOLS_CONFIG } from './config'
import { createLocPlugin } from './vite-loc-plugin'

function isLocalDev(nuxt: any): boolean {
  // Never run during nuxt build, nuxt generate, or nuxt preview
  if (!nuxt.options.dev) return false

  // Never run in CI/CD pipelines or explicit production mode
  if (process.env.CI || process.env.NODE_ENV === 'production') return false

  return true
}

export default defineNuxtModule({
  meta: {
    name: DEVTOOLS_CONFIG.name,
    configKey: DEVTOOLS_CONFIG.configKey,
  },
  setup(_options, nuxt) {
    if (!isLocalDev(nuxt)) return

    const { resolve } = createResolver(import.meta.url)

    // Ensure raw .ts/.vue files inside node_modules/pspt-devtools are transpiled
    nuxt.options.build.transpile.push(DEVTOOLS_CONFIG.name)

    // Pass real project rootDir to local server handlers
    nuxt.options.runtimeConfig.psptDevtoolsRootDir = nuxt.options.rootDir

    // 1. Inject data-dt-loc="file:line:col" into Vue templates (SSR + client)
    addVitePlugin(createLocPlugin(nuxt.options.rootDir))

    // 2. Local endpoint to open files in VS Code / Cursor / Windsurf / etc.
    addServerHandler({
      route: `/${DEVTOOLS_CONFIG.routePrefix}/open`,
      method: 'post',
      handler: resolve('./runtime/server/open-editor.post.mjs'),
    })

    // 3. Local endpoint to inspect HTTP security headers of the current route
    addServerHandler({
      route: `/${DEVTOOLS_CONFIG.routePrefix}/security-headers`,
      method: 'get',
      handler: resolve('./runtime/server/security-headers.get.mjs'),
    })

    // 4. Mount floating DevTools UI on the client
    addPlugin({
      src: resolve('./runtime/app/plugin.client'),
      mode: 'client',
    })
  },
})
