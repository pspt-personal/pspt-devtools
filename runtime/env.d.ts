/// <reference types="vite/client" />

declare module '#app' {
  export function defineNuxtPlugin(plugin: (nuxtApp: any) => void): any
}

interface ImportMeta {
  readonly dev: boolean
}
