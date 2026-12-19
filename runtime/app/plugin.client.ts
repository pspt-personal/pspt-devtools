import { createApp } from 'vue'
import { defineNuxtPlugin } from '#app'
import { DEVTOOLS_CONFIG } from '../../config'
import DevToolsPanel from './DevToolsPanel.vue'

function isLocalHost(): boolean {
  const host = window.location.hostname
  return (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '[::1]' ||
    host.endsWith('.local')
  )
}

export default defineNuxtPlugin((nuxtApp) => {
  if (!import.meta.dev || !isLocalHost()) return

  nuxtApp.hook('app:mounted', () => {
    if (document.getElementById(DEVTOOLS_CONFIG.rootId)) return

    const root = document.createElement('div')
    root.id = DEVTOOLS_CONFIG.rootId
    root.setAttribute(DEVTOOLS_CONFIG.dataAttr, 'true')
    document.body.appendChild(root)

    createApp(DevToolsPanel, { nuxtApp }).mount(root)
  })
})
