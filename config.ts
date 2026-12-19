export const DEVTOOLS_CONFIG = {
  /** Package / module name */
  name: 'pspt-devtools',
  /** nuxt.config.ts key */
  configKey: 'psptDevtools',
  /** Display title in the drawer header */
  title: 'DevTools',
  /** Prefix for local server routes: /__<routePrefix>/open, etc. */
  routePrefix: '__pspt-devtools',
  /** DOM root id & data attribute */
  rootId: '__pspt-devtools-root',
  dataAttr: 'data-pspt-devtools',
  /** Template attribute injected by Vite */
  locAttr: 'data-dt-loc',
  /** localStorage key prefix */
  storagePrefix: 'pspt-devtools',
} as const
