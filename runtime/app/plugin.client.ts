import { createApp } from 'vue'
import { defineNuxtPlugin } from '#app'
import { DEVTOOLS_CONFIG } from '../../config'
import DevToolsPanel from './DevToolsPanel.vue'

export default defineNuxtPlugin((nuxtApp) => {
  nuxtApp.hook('app:mounted', () => {
    if (document.getElementById(DEVTOOLS_CONFIG.rootId)) return

    const root = document.createElement('div')
    root.id = DEVTOOLS_CONFIG.rootId
    root.setAttribute(DEVTOOLS_CONFIG.dataAttr, 'true')
    document.body.appendChild(root)

    createApp(DevToolsPanel, { nuxtApp }).mount(root)
  })
})
