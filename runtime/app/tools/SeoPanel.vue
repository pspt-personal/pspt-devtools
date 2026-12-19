<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'

interface SeoTag {
  kind: 'meta' | 'link'
  key: string
  value: string
}

interface SeoData {
  title: string
  description: string
  canonical: string
  ogTitle: string
  ogDescription: string
  ogImage: string
  twitterCard: string
  url: string
  tags: SeoTag[]
}

const emit = defineEmits<{
  (e: 'status', payload: { passed: number; total: number }): void
}>()

const seo = ref<SeoData>({
  title: '',
  description: '',
  canonical: '',
  ogTitle: '',
  ogDescription: '',
  ogImage: '',
  twitterCard: '',
  url: '',
  tags: [],
})

const status = ref<'idle' | 'spinning' | 'done'>('idle')
let spinTimer: ReturnType<typeof setTimeout> | null = null
let doneTimer: ReturnType<typeof setTimeout> | null = null
let headObserver: MutationObserver | null = null

const checks = computed(() => {
  const tLen = seo.value.title.length
  const dLen = seo.value.description.length
  return [
    { label: `Title (${tLen})`, ok: tLen >= 10 && tLen <= 65, hint: tLen === 0 ? 'Missing' : tLen > 65 ? 'Too long (>65)' : 'Good' },
    { label: `Description (${dLen})`, ok: dLen >= 50 && dLen <= 165, hint: dLen === 0 ? 'Missing' : dLen > 165 ? 'Too long (>165)' : 'Good' },
    { label: 'Canonical', ok: Boolean(seo.value.canonical), hint: seo.value.canonical ? 'Set' : 'Missing' },
    { label: 'OG Image', ok: Boolean(seo.value.ogImage), hint: seo.value.ogImage ? 'Set' : 'Missing' },
  ]
})

function refresh(withFeedback = false) {
  const tags: SeoTag[] = []
  const getMeta = (sel: string) => document.head.querySelector(sel)?.getAttribute('content')?.trim() || ''

  document.head.querySelectorAll('meta').forEach((el) => {
    const key =
      el.getAttribute('name') ||
      el.getAttribute('property') ||
      el.getAttribute('http-equiv') ||
      (el.getAttribute('charset') ? 'charset' : '')
    const value = el.getAttribute('content') || el.getAttribute('charset') || ''
    if (key) tags.push({ kind: 'meta', key, value })
  })

  document.head.querySelectorAll('link[rel="canonical"], link[rel="icon"]').forEach((el) => {
    const rel = el.getAttribute('rel') || 'link'
    const href = el.getAttribute('href') || ''
    if (href) tags.push({ kind: 'link', key: rel, value: href })
  })

  seo.value = {
    title: document.title || '',
    description: getMeta('meta[name="description"]'),
    canonical: document.head.querySelector('link[rel="canonical"]')?.getAttribute('href')?.trim() || '',
    ogTitle: getMeta('meta[property="og:title"]'),
    ogDescription: getMeta('meta[property="og:description"]'),
    ogImage: getMeta('meta[property="og:image"]'),
    twitterCard: getMeta('meta[name="twitter:card"]'),
    url: window.location.href,
    tags,
  }

  emit('status', {
    passed: checks.value.filter((c) => c.ok).length,
    total: checks.value.length,
  })

  if (withFeedback) {
    if (spinTimer) clearTimeout(spinTimer)
    if (doneTimer) clearTimeout(doneTimer)
    status.value = 'spinning'
    spinTimer = setTimeout(() => {
      status.value = 'done'
      doneTimer = setTimeout(() => { status.value = 'idle' }, 1200)
    }, 320)
  }
}

onMounted(() => {
  refresh()
  headObserver = new MutationObserver(() => refresh())
  headObserver.observe(document.head, {
    childList: true,
    subtree: true,
    attributes: true,
    characterData: true,
  })
})

onBeforeUnmount(() => {
  if (spinTimer) clearTimeout(spinTimer)
  if (doneTimer) clearTimeout(doneTimer)
  headObserver?.disconnect()
})

defineExpose({ refresh })
</script>

<template>
  <div class="dt-stack">
    <div class="dt-surface">
      <div class="dt-label">Search Preview</div>
      <div class="dt-google-url">{{ seo.url }}</div>
      <div class="dt-google-title">{{ seo.title || '(Missing <title>)' }}</div>
      <div class="dt-google-desc">{{ seo.description || '(Missing meta description)' }}</div>
    </div>

    <div class="dt-surface">
      <div class="dt-label">Social / OG</div>
      <div class="dt-og">
        <img v-if="seo.ogImage" :src="seo.ogImage" alt="OG" class="dt-og-img" />
        <div v-else class="dt-og-empty">No og:image</div>
        <div class="dt-og-body">
          <div class="dt-og-title">{{ seo.ogTitle || seo.title || '(No title)' }}</div>
          <div class="dt-dim">{{ seo.ogDescription || seo.description || '(No description)' }}</div>
        </div>
      </div>
    </div>

    <div class="dt-checks">
      <div v-for="c in checks" :key="c.label" class="dt-check">
        <span :class="c.ok ? 'dt-ok' : 'dt-warn'">{{ c.ok ? '✓' : '!' }}</span>
        <div>
          <div class="dt-check-name">{{ c.label }}</div>
          <div class="dt-dim">{{ c.hint }}</div>
        </div>
      </div>
    </div>

    <div class="dt-surface" :class="{ pulse: status === 'done' }">
      <div class="dt-pop-head">
        <span class="dt-label">Head Tags ({{ seo.tags.length }})</span>
        <button type="button" class="dt-action-btn" :class="{ done: status === 'done' }" @click="refresh(true)">
          <svg
            class="dt-action-ico"
            :class="{ spin: status === 'spinning' }"
            viewBox="0 0 24 24"
            width="12"
            height="12"
            fill="none"
            stroke="currentColor"
            stroke-width="2.2"
          >
            <path d="M21 12a9 9 0 1 1-2.64-6.36" stroke-linecap="round" />
            <path d="M21 3v6h-6" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
          <span>{{ status === 'spinning' ? 'Refreshing…' : status === 'done' ? 'Refreshed ✓' : 'Refresh' }}</span>
        </button>
      </div>
      <table v-if="seo.tags.length" class="dt-table">
        <tbody>
          <tr v-for="(tag, i) in seo.tags" :key="i">
            <td class="dt-td-k">{{ tag.key }}</td>
            <td class="dt-td-v">{{ tag.value }}</td>
          </tr>
        </tbody>
      </table>
      <p v-else class="dt-dim">No meta tags found.</p>
    </div>
  </div>
</template>

<style scoped>
.dt-google-url { font-size: 11px; color: var(--dt-muted); word-break: break-all; }
.dt-google-title { font-size: 14px; font-weight: 600; color: var(--dt-link); }
.dt-google-desc { font-size: 12px; color: var(--dt-text); opacity: 0.8; }
.dt-og { border: 1px solid var(--dt-border); border-radius: 7px; overflow: hidden; }
.dt-og-img { width: 100%; max-height: 120px; object-fit: cover; display: block; }
.dt-og-empty { height: 54px; display: grid; place-items: center; font-size: 11px; color: var(--dt-muted); }
.dt-og-body { padding: 7px 9px; }
.dt-og-title { font-weight: 600; font-size: 12.5px; }
</style>
