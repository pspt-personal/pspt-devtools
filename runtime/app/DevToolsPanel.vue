<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { DEVTOOLS_CONFIG } from '../../config'
import PerfPanel from './tools/PerfPanel.vue'
import SeoPanel from './tools/SeoPanel.vue'
import PiniaPanel from './tools/PiniaPanel.vue'
import SecurityPanel from './tools/SecurityPanel.vue'
import './devtools.css'

type EditorChoice =
  | 'auto'
  | 'code'
  | 'code-insiders'
  | 'cursor'
  | 'windsurf'
  | 'zed'
  | 'webstorm'
  | 'subl'

type DrawerView = 'menu' | 'perf' | 'seo' | 'security' | 'pinia'

interface ComponentEntry {
  name: string
  file: string | null
  isExternal: boolean
}

interface InspectedInfo {
  tag: string
  textPreview: string
  width: number
  height: number
  file: string | null
  line: number
  column: number
  tagLine: number
  tagColumn: number
  hasExactTextLoc: boolean
  isExternal: boolean
  components: ComponentEntry[]
}

const EDITOR_LABELS: Record<EditorChoice, string> = {
  auto: 'IDE',
  code: 'VS Code',
  'code-insiders': 'VS Code Insiders',
  cursor: 'Cursor',
  windsurf: 'Windsurf',
  zed: 'Zed',
  webstorm: 'WebStorm',
  subl: 'Sublime',
}

const VALID_EDITORS = new Set<EditorChoice>(Object.keys(EDITOR_LABELS) as EditorChoice[])
const EDITOR_STORAGE_KEY = `${DEVTOOLS_CONFIG.storagePrefix}-editor`

const props = defineProps<{ nuxtApp: any }>()

// Theme detection
const isDark = ref(false)
function detectSiteTheme() {
  const parseRgb = (bg: string): [number, number, number, number] | null => {
    const m = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/)
    if (!m) return null
    return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])]
  }
  const bodyBg = parseRgb(getComputedStyle(document.body).backgroundColor)
  const htmlBg = parseRgb(getComputedStyle(document.documentElement).backgroundColor)
  const picked = bodyBg && bodyBg[3] > 0.05 ? bodyBg : htmlBg && htmlBg[3] > 0.05 ? htmlBg : null
  if (picked) {
    const lum = (0.299 * picked[0] + 0.587 * picked[1] + 0.114 * picked[2]) / 255
    isDark.value = lum < 0.5
  } else {
    isDark.value = window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false
  }
}

// Drawer & tool badges
const drawerOpen = ref(false)
const activeView = ref<DrawerView>('menu')
const editor = ref<EditorChoice>('auto')
const feedbackMsg = ref('')
let feedbackTimer: ReturnType<typeof setTimeout> | null = null

const perfBadge = ref({ score: 100, tone: 'green' as 'green' | 'yellow' | 'red' })
const seoBadge = ref({ passed: 0, total: 4 })
const secBadge = ref({ passed: 0, total: 0, scanned: false })

function flashFeedback(msg: string) {
  feedbackMsg.value = msg
  if (feedbackTimer) clearTimeout(feedbackTimer)
  feedbackTimer = setTimeout(() => { feedbackMsg.value = '' }, 2000)
}

function toggleDrawer() {
  drawerOpen.value = !drawerOpen.value
  if (drawerOpen.value) {
    stopPointer()
    activeView.value = 'menu'
  }
}

function openView(view: DrawerView) {
  activeView.value = view
}

watch(editor, (val) => {
  try {
    localStorage.setItem(EDITOR_STORAGE_KEY, val)
  } catch {}
})

// Pointer inspector
const pointerActive = ref(false)
const hoveredInfo = ref<InspectedInfo | null>(null)
const hoverBoxStyle = ref<Record<string, string>>({})
const hoverTipStyle = ref<Record<string, string>>({})
const pinnedEl = ref<Element | null>(null)
const pinnedInfo = ref<InspectedInfo | null>(null)
const pinnedBoxStyle = ref<Record<string, string>>({})
const popoverStyle = ref<Record<string, string>>({})

function parseLoc(raw: string | null) {
  if (!raw) return null
  const [mainPart, textPart] = raw.split('|')
  const mainMatch = mainPart?.match(/^(.+):(\d+):(\d+)$/)
  if (!mainMatch) return null
  const textMatch = textPart?.match(/^(\d+):(\d+)$/)
  return {
    file: mainMatch[1] ?? '',
    tagLine: Number(mainMatch[2]) || 1,
    tagCol: Number(mainMatch[3]) || 1,
    textLine: textMatch ? Number(textMatch[1]) || 1 : null,
    textCol: textMatch ? Number(textMatch[2]) || 1 : null,
  }
}

function normalizeDisplayPath(raw: string): string {
  const clean = raw.replace(/\\/g, '/')
  const nmIdx = clean.indexOf('/node_modules/')
  if (nmIdx !== -1) return clean.slice(nmIdx + 1)
  for (const marker of ['/app/', '/pages/', '/components/', '/layouts/', '/src/']) {
    const idx = clean.indexOf(marker)
    if (idx !== -1) return clean.slice(idx + 1)
  }
  return clean
}

function getComponentChain(el: Element): ComponentEntry[] {
  const chain: ComponentEntry[] = []
  let comp = (el as any).__vueParentComponent
  const seen = new Set()
  while (comp && !seen.has(comp) && chain.length < 10) {
    seen.add(comp)
    const rawFile: string | null = comp.type?.__file || null
    const cleanFile = rawFile ? rawFile.replace(/\\/g, '/') : null
    const isExternal = Boolean(cleanFile?.includes('/node_modules/'))
    const fileName = cleanFile?.split('/').pop()?.replace('.vue', '')
    const name = comp.type?.__name || comp.type?.name || fileName || 'Anonymous'
    if (cleanFile) chain.push({ name, file: cleanFile, isExternal })
    comp = comp.parent
  }
  return chain
}

function findOwnLocElement(el: Element): Element | null {
  const startComp = (el as any).__vueParentComponent
  let curr: Element | null = el
  while (curr && curr !== document.body && curr !== document.documentElement) {
    if (curr.hasAttribute(DEVTOOLS_CONFIG.locAttr)) {
      const currComp = (curr as any).__vueParentComponent
      if (curr === el || !startComp || !currComp || currComp === startComp) return curr
      return null
    }
    curr = curr.parentElement
  }
  return null
}

function getDirectTextSnippet(el: Element): string {
  let text = ''
  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType === Node.TEXT_NODE) text += node.textContent || ''
  }
  const cleaned = (text.trim() || el.textContent?.trim() || '').replace(/\s+/g, ' ')
  return cleaned.length > 56 ? `${cleaned.slice(0, 56)}…` : cleaned
}

function inspectElement(el: Element): InspectedInfo {
  const rect = el.getBoundingClientRect()
  const locEl = findOwnLocElement(el)
  const parsed = parseLoc(locEl?.getAttribute(DEVTOOLS_CONFIG.locAttr) ?? null)
  const components = getComponentChain(el)

  if (parsed) {
    const useTextLoc = parsed.textLine !== null && parsed.textCol !== null
    return {
      tag: el.tagName.toLowerCase(),
      textPreview: getDirectTextSnippet(el),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
      file: parsed.file,
      line: useTextLoc ? parsed.textLine! : parsed.tagLine,
      column: useTextLoc ? parsed.textCol! : parsed.tagCol,
      tagLine: parsed.tagLine,
      tagColumn: parsed.tagCol,
      hasExactTextLoc: useTextLoc && (parsed.textLine !== parsed.tagLine || parsed.textCol !== parsed.tagCol),
      isExternal: false,
      components,
    }
  }

  const nearest = components[0] ?? null
  return {
    tag: el.tagName.toLowerCase(),
    textPreview: getDirectTextSnippet(el),
    width: Math.round(rect.width),
    height: Math.round(rect.height),
    file: nearest?.file ?? null,
    line: 1,
    column: 1,
    tagLine: 1,
    tagColumn: 1,
    hasExactTextLoc: false,
    isExternal: nearest?.isExternal ?? false,
    components,
  }
}

function updatePinnedPosition() {
  if (!pinnedEl.value || !pinnedInfo.value) return
  const rect = pinnedEl.value.getBoundingClientRect()
  pinnedBoxStyle.value = { top: `${rect.top}px`, left: `${rect.left}px`, width: `${rect.width}px`, height: `${rect.height}px` }
  const cardWidth = Math.min(340, window.innerWidth - 24)
  const estimatedHeight = 200
  const spaceBelow = window.innerHeight - rect.bottom
  const top = spaceBelow >= estimatedHeight + 16 ? rect.bottom + 10 : Math.max(12, rect.top - estimatedHeight - 10)
  const left = Math.max(12, Math.min(rect.left, window.innerWidth - cardWidth - 12))
  popoverStyle.value = { top: `${top}px`, left: `${left}px`, width: `${cardWidth}px` }
}

async function openInEditor(file: string | null, line = 1, column = 1) {
  if (!file) return flashFeedback('No source file')
  try {
    const res = await fetch(`/${DEVTOOLS_CONFIG.routePrefix}/open`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ file, line, column, editor: editor.value }),
    })
    const data = (await res.json().catch(() => ({}))) as { message?: string; editorLabel?: string }
    if (!res.ok) throw new Error(data.message || 'Open failed')
    flashFeedback(`Opened in ${data.editorLabel || EDITOR_LABELS[editor.value]} ✓`)
  } catch (err: unknown) {
    flashFeedback(err instanceof Error ? err.message : `Couldn't launch IDE`)
  }
}

async function copyLocation(file: string | null, line: number, column: number) {
  if (!file) return
  try {
    await navigator.clipboard?.writeText(`${normalizeDisplayPath(file)}:${line}:${column}`)
    flashFeedback('Copied path ✓')
  } catch {
    flashFeedback('Copy failed')
  }
}

function startPointer() {
  pinnedEl.value = null
  pinnedInfo.value = null
  drawerOpen.value = false
  pointerActive.value = true
  document.documentElement.style.cursor = 'crosshair'
}

function stopPointer() {
  pointerActive.value = false
  hoveredInfo.value = null
  document.documentElement.style.cursor = ''
}

function togglePointer() {
  pointerActive.value ? stopPointer() : startPointer()
}

function closePopover() {
  pinnedEl.value = null
  pinnedInfo.value = null
  feedbackMsg.value = ''
}

function isOwnElement(el: Element | null) {
  return Boolean(el?.closest(`[${DEVTOOLS_CONFIG.dataAttr}]`))
}

function handleMouseMove(e: MouseEvent) {
  if (!pointerActive.value) return
  const target = e.target as Element | null
  if (!target || isOwnElement(target)) { hoveredInfo.value = null; return }
  const rect = target.getBoundingClientRect()
  hoveredInfo.value = inspectElement(target)
  hoverBoxStyle.value = { top: `${rect.top}px`, left: `${rect.left}px`, width: `${rect.width}px`, height: `${rect.height}px` }
  const tipTop = rect.top > 40 ? rect.top - 32 : Math.min(window.innerHeight - 38, rect.bottom + 8)
  const tipLeft = Math.max(8, Math.min(rect.left, window.innerWidth - 320))
  hoverTipStyle.value = { top: `${tipTop}px`, left: `${tipLeft}px` }
}

function handlePointerClick(e: MouseEvent) {
  if (!pointerActive.value) return
  const target = e.target as Element | null
  if (!target || isOwnElement(target)) return
  e.preventDefault()
  e.stopPropagation()
  pinnedEl.value = target
  pinnedInfo.value = inspectElement(target)
  stopPointer()
  updatePinnedPosition()
}

function handleOutsideMouseDown(e: MouseEvent) {
  if (pointerActive.value || !pinnedInfo.value) return
  if (!isOwnElement(e.target as Element | null)) closePopover()
}

function handleKeyDown(e: KeyboardEvent) {
  if (e.altKey && e.shiftKey && e.code === 'KeyC') {
    e.preventDefault()
    togglePointer()
  } else if (e.key === 'Escape') {
    if (pointerActive.value) stopPointer()
    else if (pinnedInfo.value) closePopover()
    else if (drawerOpen.value) activeView.value !== 'menu' ? (activeView.value = 'menu') : (drawerOpen.value = false)
  }
}

let themeObserver: MutationObserver | null = null

onMounted(() => {
  try {
    const saved = localStorage.getItem(EDITOR_STORAGE_KEY) as EditorChoice | null
    if (saved && VALID_EDITORS.has(saved)) editor.value = saved
  } catch {}
  detectSiteTheme()
  themeObserver = new MutationObserver(() => detectSiteTheme())
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] })
  themeObserver.observe(document.body, { attributes: true, attributeFilter: ['class', 'style'] })
  window.addEventListener('mousemove', handleMouseMove, true)
  window.addEventListener('click', handlePointerClick, true)
  window.addEventListener('mousedown', handleOutsideMouseDown)
  window.addEventListener('keydown', handleKeyDown)
  window.addEventListener('scroll', updatePinnedPosition, true)
  window.addEventListener('resize', updatePinnedPosition)
})

onBeforeUnmount(() => {
  stopPointer()
  if (feedbackTimer) clearTimeout(feedbackTimer)
  themeObserver?.disconnect()
  window.removeEventListener('mousemove', handleMouseMove, true)
  window.removeEventListener('click', handlePointerClick, true)
  window.removeEventListener('mousedown', handleOutsideMouseDown)
  window.removeEventListener('keydown', handleKeyDown)
  window.removeEventListener('scroll', updatePinnedPosition, true)
  window.removeEventListener('resize', updatePinnedPosition)
})
</script>

<template>
  <div class="dt-root" :class="isDark ? 'dt-dark' : 'dt-light'">
    <!-- Pointer hover highlight -->
    <div v-if="pointerActive && hoveredInfo" class="dt-highlight" :style="hoverBoxStyle" />
    <div v-if="pointerActive && hoveredInfo" class="dt-hover-tip" :style="hoverTipStyle">
      <span class="dt-accent">&lt;{{ hoveredInfo.tag }}&gt;</span>
      <span class="dt-dim">{{ hoveredInfo.width }}×{{ hoveredInfo.height }}</span>
      <span v-if="hoveredInfo.file" class="dt-path">{{ normalizeDisplayPath(hoveredInfo.file) }}:{{ hoveredInfo.line }}</span>
    </div>

    <!-- Pinned highlight + popover -->
    <div v-if="pinnedInfo" class="dt-highlight pinned" :style="pinnedBoxStyle" />
    <div v-if="pinnedInfo" class="dt-popover" :style="popoverStyle">
      <div class="dt-pop-head">
        <div class="dt-pop-title">
          <span class="dt-tag-pill">&lt;{{ pinnedInfo.tag }}&gt;</span>
          <span class="dt-dim">{{ pinnedInfo.width }}×{{ pinnedInfo.height }}</span>
          <span v-if="pinnedInfo.isExternal" class="dt-ext-pill">node_modules</span>
        </div>
        <button type="button" class="dt-icon-x" title="Close (Esc)" @click="closePopover">✕</button>
      </div>
      <p v-if="pinnedInfo.textPreview" class="dt-preview">“{{ pinnedInfo.textPreview }}”</p>
      <div class="dt-loc-box">
        <div class="dt-loc-file">{{ pinnedInfo.file ? normalizeDisplayPath(pinnedInfo.file) : 'Source unavailable' }}</div>
        <div v-if="pinnedInfo.file" class="dt-loc-meta">
          <span>Line {{ pinnedInfo.line }}, Col {{ pinnedInfo.column }}</span>
          <button
            v-if="pinnedInfo.hasExactTextLoc"
            type="button"
            class="dt-link-btn"
            @click="openInEditor(pinnedInfo.file, pinnedInfo.tagLine, pinnedInfo.tagColumn)"
          >
            Tag at :{{ pinnedInfo.tagLine }}
          </button>
        </div>
      </div>
      <div v-if="pinnedInfo.components.length > 1" class="dt-crumbs">
        <button
          v-for="(comp, idx) in pinnedInfo.components.slice(0, 4)"
          :key="idx"
          type="button"
          class="dt-crumb"
          :class="{ external: comp.isExternal }"
          @click="openInEditor(comp.file, 1, 1)"
        >
          {{ comp.name }}
        </button>
      </div>
      <div class="dt-pop-actions">
        <button type="button" class="dt-btn-primary" :disabled="!pinnedInfo.file" @click="openInEditor(pinnedInfo.file, pinnedInfo.line, pinnedInfo.column)">
          Open in {{ EDITOR_LABELS[editor] }}
        </button>
        <button type="button" class="dt-btn-ghost" :disabled="!pinnedInfo.file" @click="copyLocation(pinnedInfo.file, pinnedInfo.line, pinnedInfo.column)">
          Copy
        </button>
        <button type="button" class="dt-btn-ghost" @click="startPointer">Pick</button>
        <select v-model="editor" class="dt-mini-select">
          <option value="auto">Auto IDE</option>
          <option value="code">VS Code</option>
          <option value="cursor">Cursor</option>
          <option value="windsurf">Windsurf</option>
          <option value="code-insiders">VS Code Insiders</option>
          <option value="zed">Zed</option>
          <option value="webstorm">WebStorm</option>
          <option value="subl">Sublime</option>
        </select>
      </div>
      <div v-if="feedbackMsg" class="dt-inline-fb">{{ feedbackMsg }}</div>
    </div>

    <!-- Corner FAB -->
    <div class="dt-fab" :class="{ active: pointerActive || drawerOpen }">
      <button type="button" class="dt-fab-btn" :class="{ on: pointerActive }" title="Inspect element (Alt+Shift+C)" @click="togglePointer">
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M4 4l7 17 2.5-6.5L20 12 4 4z" stroke-linejoin="round" />
        </svg>
      </button>
      <span class="dt-fab-sep" />
      <button type="button" class="dt-fab-btn" :class="{ on: drawerOpen }" title="Open DevTools Menu" @click="toggleDrawer">
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2">
          <rect x="3" y="4" width="18" height="16" rx="3" />
          <path d="M9 4v16" />
        </svg>
      </button>
    </div>

    <!-- Drawer -->
    <aside v-if="drawerOpen" class="dt-drawer">
      <header class="dt-drawer-head">
        <div class="dt-head-left">
          <button v-if="activeView !== 'menu'" type="button" class="dt-back-btn" @click="openView('menu')">← Menu</button>
          <span class="dt-drawer-title">
            {{
              activeView === 'menu'
                ? DEVTOOLS_CONFIG.title
                : activeView === 'perf'
                  ? 'Performance'
                  : activeView === 'seo'
                    ? 'SEO'
                    : activeView === 'security'
                      ? 'Security'
                      : 'Pinia'
            }}
          </span>
        </div>
        <button type="button" class="dt-icon-x" title="Close (Esc)" @click="drawerOpen = false">✕</button>
      </header>

      <div class="dt-drawer-body">
        <div v-if="activeView === 'menu'" class="dt-menu-list">
          <button type="button" class="dt-menu-card" @click="openView('perf')">
            <div class="dt-menu-top">
              <span class="dt-menu-name">Performance</span>
              <span class="dt-badge" :class="perfBadge.tone">{{ perfBadge.score }} / 100</span>
            </div>
            <p class="dt-menu-desc">Load speed, Core Web Vitals, and heaviest page requests.</p>
          </button>

          <button type="button" class="dt-menu-card" @click="openView('seo')">
            <div class="dt-menu-top">
              <span class="dt-menu-name">SEO</span>
              <span class="dt-badge" :class="seoBadge.passed === seoBadge.total ? 'green' : 'yellow'">
                {{ seoBadge.passed }}/{{ seoBadge.total }} checks
              </span>
            </div>
            <p class="dt-menu-desc">Google search card, Open Graph preview, and meta tags.</p>
          </button>

          <button type="button" class="dt-menu-card" @click="openView('security')">
            <div class="dt-menu-top">
              <span class="dt-menu-name">Security</span>
              <span v-if="secBadge.scanned" class="dt-badge" :class="secBadge.passed === secBadge.total ? 'green' : 'yellow'">
                {{ secBadge.passed }}/{{ secBadge.total }} passed
              </span>
              <span v-else class="dt-badge neutral">Not scanned</span>
            </div>
            <p class="dt-menu-desc">Automated XSS, CSRF, header, cookie & link scan.</p>
          </button>

          <button type="button" class="dt-menu-card" @click="openView('pinia')">
            <div class="dt-menu-top">
              <span class="dt-menu-name">Pinia</span>
              <span v-if="props.nuxtApp?.$pinia" class="dt-badge green">Active</span>
              <span v-else class="dt-badge neutral">Not installed</span>
            </div>
            <p class="dt-menu-desc">Inspect, edit, and reset reactive Pinia stores live.</p>
          </button>
        </div>

        <PerfPanel v-show="activeView === 'perf'" @status="perfBadge = $event" />
        <SeoPanel v-show="activeView === 'seo'" @status="seoBadge = $event" />
        <SecurityPanel v-show="activeView === 'security'" @status="secBadge = $event" />
        <PiniaPanel v-show="activeView === 'pinia'" :nuxt-app="props.nuxtApp" />
      </div>
    </aside>
  </div>
</template>

<style scoped>
.dt-highlight { position: fixed; z-index: 99996; pointer-events: none; border: 1.5px dashed var(--dt-accent); background: var(--dt-accent-soft); border-radius: 4px; transition: all 45ms ease; }
.dt-highlight.pinned { border-style: solid; border-width: 2px; }
.dt-hover-tip { position: fixed; z-index: 99998; pointer-events: none; display: flex; align-items: center; gap: 6px; padding: 4px 9px; border-radius: 7px; background: var(--dt-bg); backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px); border: 1px solid var(--dt-border); box-shadow: var(--dt-shadow); font: 11.5px/1.3 ui-monospace, monospace; max-width: 85vw; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dt-accent { color: var(--dt-accent); font-weight: 700; }
.dt-path { color: var(--dt-text); }
.dt-popover { position: fixed; z-index: 99999; background: var(--dt-bg); backdrop-filter: blur(16px); -webkit-backdrop-filter: blur(16px); border: 1px solid var(--dt-border); border-radius: 12px; box-shadow: var(--dt-shadow); padding: 10px 12px; display: flex; flex-direction: column; gap: 8px; font-size: 12.5px; }
.dt-pop-title { display: flex; align-items: center; gap: 6px; }
.dt-tag-pill { font: 11.5px ui-monospace, monospace; font-weight: 700; color: var(--dt-accent); background: var(--dt-accent-soft); padding: 2px 6px; border-radius: 5px; }
.dt-ext-pill { font-size: 10px; color: var(--dt-muted); border: 1px solid var(--dt-border); padding: 1px 5px; border-radius: 999px; }
.dt-preview { margin: 0; font-size: 12px; color: var(--dt-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dt-loc-box { background: var(--dt-surface); border: 1px solid var(--dt-border); border-radius: 8px; padding: 7px 9px; display: flex; flex-direction: column; gap: 3px; }
.dt-loc-file { font: 12px/1.35 ui-monospace, monospace; color: var(--dt-text); word-break: break-all; font-weight: 600; }
.dt-loc-meta { display: flex; align-items: center; justify-content: space-between; font-size: 11px; color: var(--dt-muted); }
.dt-crumbs { display: flex; flex-wrap: wrap; gap: 4px; }
.dt-crumb { border: 1px solid var(--dt-border); background: transparent; color: var(--dt-text); font: 11px ui-monospace, monospace; padding: 2px 6px; border-radius: 5px; cursor: pointer; }
.dt-crumb.external { opacity: 0.6; }
.dt-mini-select { margin-left: auto; background: transparent; color: var(--dt-muted); border: 1px solid var(--dt-border); border-radius: 6px; padding: 3px 5px; font-size: 11px; cursor: pointer; }
.dt-link-btn { border: none; background: transparent; color: var(--dt-accent); font-size: 11px; font-weight: 600; cursor: pointer; padding: 2px 6px; border-radius: 5px; }
.dt-icon-x { border: none; background: transparent; color: var(--dt-muted); cursor: pointer; padding: 3px 6px; font-size: 13px; border-radius: 6px; }
.dt-icon-x:hover { background: var(--dt-surface-hover); color: var(--dt-text); }
.dt-fab { position: fixed; bottom: 14px; right: 14px; z-index: 99997; display: inline-flex; align-items: center; gap: 2px; padding: 3px; border-radius: 999px; background: var(--dt-bg); backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px); border: 1px solid var(--dt-border); box-shadow: var(--dt-shadow); opacity: 0.48; transition: opacity 150ms ease; }
.dt-fab:hover, .dt-fab.active { opacity: 1; }
.dt-fab-btn { width: 28px; height: 28px; display: grid; place-items: center; border: none; border-radius: 999px; background: transparent; color: var(--dt-text); cursor: pointer; }
.dt-fab-btn:hover { background: var(--dt-surface-hover); }
.dt-fab-btn.on { background: var(--dt-accent); color: var(--dt-accent-text); }
.dt-fab-sep { width: 1px; height: 14px; background: var(--dt-border); }
.dt-drawer { position: fixed; bottom: 54px; right: 14px; z-index: 99997; width: min(440px, calc(100vw - 28px)); max-height: 70vh; display: flex; flex-direction: column; background: var(--dt-bg); backdrop-filter: blur(16px); -webkit-backdrop-filter: blur(16px); border: 1px solid var(--dt-border); border-radius: 14px; box-shadow: var(--dt-shadow); overflow: hidden; font-size: 12.5px; }
.dt-drawer-head { display: flex; align-items: center; justify-content: space-between; padding: 9px 11px; border-bottom: 1px solid var(--dt-border); }
.dt-head-left { display: flex; align-items: center; gap: 8px; }
.dt-drawer-title { font-size: 13px; font-weight: 700; }
.dt-back-btn { border: 1px solid var(--dt-border); background: var(--dt-surface); color: var(--dt-text); font-size: 11px; font-weight: 600; padding: 3px 8px; border-radius: 6px; cursor: pointer; }
.dt-drawer-body { padding: 10px; overflow-y: auto; flex: 1; }
.dt-menu-list { display: flex; flex-direction: column; gap: 8px; }
.dt-menu-card { text-align: left; background: var(--dt-surface); border: 1px solid var(--dt-border); border-radius: 10px; padding: 10px 12px; display: flex; flex-direction: column; gap: 5px; cursor: pointer; color: var(--dt-text); }
.dt-menu-card:hover { background: var(--dt-surface-hover); border-color: var(--dt-accent); }
.dt-menu-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.dt-menu-name { font-size: 13px; font-weight: 700; }
.dt-menu-desc { margin: 0; font-size: 11.5px; line-height: 1.4; color: var(--dt-muted); }
</style>
