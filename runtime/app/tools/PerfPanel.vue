<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { DEVTOOLS_CONFIG } from '../../../config'

type ScoreTone = 'green' | 'yellow' | 'red'

interface PerfMetricItem {
  key: string
  label: string
  detail: string
  valueText: string
  score: number | null
  tone: ScoreTone | 'muted'
}

interface ResourceEntry {
  name: string
  type: string
  duration: number
  sizeKb: number
}

const emit = defineEmits<{
  (e: 'status', payload: { score: number; tone: ScoreTone }): void
}>()

const perfData = ref({
  ttfb: null as number | null,
  fcp: null as number | null,
  lcp: null as number | null,
  cls: 0,
  domReady: null as number | null,
  fullLoad: null as number | null,
  resourceCount: 0,
  totalKb: 0,
  slowest: [] as ResourceEntry[],
})

const status = ref<'idle' | 'spinning' | 'done'>('idle')
const checkedAt = ref('')
let spinTimer: ReturnType<typeof setTimeout> | null = null
let doneTimer: ReturnType<typeof setTimeout> | null = null
let lcpObserver: PerformanceObserver | null = null
let clsObserver: PerformanceObserver | null = null
let paintObserver: PerformanceObserver | null = null

function scoreMetric(value: number | null, good: number, poor: number): number | null {
  if (value === null || Number.isNaN(value) || value < 0) return null
  if (value <= good) return Math.round(100 - (value / Math.max(good, 0.001)) * 10)
  if (value <= poor) {
    const ratio = (value - good) / Math.max(poor - good, 0.001)
    return Math.round(89 - ratio * 39)
  }
  const extraRatio = Math.min(1, (value - poor) / Math.max(poor * 1.5, 0.001))
  return Math.max(0, Math.round(49 - extraRatio * 49))
}

function toneOfScore(score: number | null): ScoreTone | 'muted' {
  if (score === null) return 'muted'
  if (score >= 90) return 'green'
  if (score >= 50) return 'yellow'
  return 'red'
}

function formatMs(ms: number | null): string {
  if (ms === null) return '—'
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)} s`
  return `${Math.round(ms)} ms`
}

function refresh(withFeedback = false) {
  const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
  const fcpEntry = performance.getEntriesByName('first-contentful-paint')[0]
  const resources = performance.getEntriesByType('resource') as PerformanceResourceTiming[]

  let totalBytes = 0
  const mapped: ResourceEntry[] = []

  for (const r of resources) {
    if (r.name.includes(`/${DEVTOOLS_CONFIG.routePrefix}/`)) continue
    const bytes = r.transferSize || r.encodedBodySize || 0
    totalBytes += bytes
    const shortName = r.name.split('?')[0]?.split('/').filter(Boolean).pop() || r.name
    mapped.push({
      name: shortName,
      type: r.initiatorType || 'other',
      duration: Math.round(r.duration),
      sizeKb: Math.round((bytes / 1024) * 10) / 10,
    })
  }

  mapped.sort((a, b) => b.duration - a.duration)

  const ttfb =
    nav && nav.responseStart > 0
      ? Math.max(0, nav.responseStart - Math.max(0, nav.requestStart))
      : null
  const domReady = nav && nav.domContentLoadedEventEnd > 0 ? nav.domContentLoadedEventEnd : null
  const fullLoad = nav && nav.loadEventEnd > 0 ? nav.loadEventEnd : null
  const fcp = fcpEntry ? fcpEntry.startTime : perfData.value.fcp

  perfData.value = {
    ...perfData.value,
    ttfb,
    fcp,
    domReady,
    fullLoad,
    resourceCount: mapped.length,
    totalKb: Math.round(totalBytes / 1024),
    slowest: mapped.slice(0, 5),
  }

  checkedAt.value = new Date().toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })

  emit('status', { score: perfScore.value, tone: perfTone.value })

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

const perfMetrics = computed<PerfMetricItem[]>(() => {
  const p = perfData.value
  const ttfbScore = scoreMetric(p.ttfb, 800, 1800)
  const fcpScore = scoreMetric(p.fcp, 1800, 3000)
  const lcpScore = scoreMetric(p.lcp, 2500, 4000)
  const clsScore = scoreMetric(p.cls, 0.1, 0.25)
  const domScore = scoreMetric(p.domReady, 1500, 3500)
  const loadScore = scoreMetric(p.fullLoad, 2500, 5000)

  return [
    { key: 'lcp', label: 'LCP', detail: 'Largest Contentful Paint', valueText: formatMs(p.lcp), score: lcpScore, tone: toneOfScore(lcpScore) },
    { key: 'fcp', label: 'FCP', detail: 'First Contentful Paint', valueText: formatMs(p.fcp), score: fcpScore, tone: toneOfScore(fcpScore) },
    { key: 'ttfb', label: 'TTFB', detail: 'Server Response Time', valueText: formatMs(p.ttfb), score: ttfbScore, tone: toneOfScore(ttfbScore) },
    { key: 'cls', label: 'CLS', detail: 'Layout Shift', valueText: p.cls.toFixed(3), score: clsScore, tone: toneOfScore(clsScore) },
    { key: 'dom', label: 'DOM Ready', detail: 'DOMContentLoaded', valueText: formatMs(p.domReady), score: domScore, tone: toneOfScore(domScore) },
    { key: 'load', label: 'Full Load', detail: 'Window Load Event', valueText: formatMs(p.fullLoad), score: loadScore, tone: toneOfScore(loadScore) },
  ]
})

const perfScore = computed<number>(() => {
  const weights: Record<string, number> = { lcp: 0.3, fcp: 0.2, ttfb: 0.2, cls: 0.15, load: 0.15 }
  let sum = 0
  let total = 0
  for (const m of perfMetrics.value) {
    const w = weights[m.key]
    if (w && m.score !== null) {
      sum += m.score * w
      total += w
    }
  }
  return total === 0 ? 100 : Math.max(0, Math.min(100, Math.round(sum / total)))
})

const perfTone = computed<ScoreTone>(() =>
  perfScore.value >= 90 ? 'green' : perfScore.value >= 50 ? 'yellow' : 'red',
)

const perfLabel = computed(() =>
  perfTone.value === 'green' ? 'Fast' : perfTone.value === 'yellow' ? 'Needs Work' : 'Slow',
)

const RING_RADIUS = 32
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS
const ringDashOffset = computed(
  () => RING_CIRCUMFERENCE * (1 - Math.max(0, Math.min(100, perfScore.value)) / 100),
)

onMounted(() => {
  refresh()
  if (typeof PerformanceObserver !== 'undefined') {
    try {
      lcpObserver = new PerformanceObserver((list) => {
        const last = list.getEntries().at(-1)
        if (last) perfData.value.lcp = last.startTime
      })
      lcpObserver.observe({ type: 'largest-contentful-paint', buffered: true })
    } catch {}
    try {
      clsObserver = new PerformanceObserver((list) => {
        for (const e of list.getEntries() as Array<PerformanceEntry & { value?: number; hadRecentInput?: boolean }>) {
          if (!e.hadRecentInput && typeof e.value === 'number') perfData.value.cls += e.value
        }
      })
      clsObserver.observe({ type: 'layout-shift', buffered: true })
    } catch {}
    try {
      paintObserver = new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          if (e.name === 'first-contentful-paint') perfData.value.fcp = e.startTime
        }
      })
      paintObserver.observe({ type: 'paint', buffered: true })
    } catch {}
  }
})

onBeforeUnmount(() => {
  if (spinTimer) clearTimeout(spinTimer)
  if (doneTimer) clearTimeout(doneTimer)
  lcpObserver?.disconnect()
  clsObserver?.disconnect()
  paintObserver?.disconnect()
})

defineExpose({ refresh })
</script>

<template>
  <div class="dt-stack">
    <div class="dt-surface dt-score-card" :class="{ pulse: status === 'done' }">
      <div class="dt-ring-wrap">
        <svg class="dt-ring-svg" viewBox="0 0 80 80">
          <circle class="dt-ring-track" cx="40" cy="40" :r="RING_RADIUS" />
          <circle
            class="dt-ring-bar"
            :class="perfTone"
            cx="40"
            cy="40"
            :r="RING_RADIUS"
            :stroke-dasharray="RING_CIRCUMFERENCE"
            :stroke-dashoffset="ringDashOffset"
          />
        </svg>
        <span class="dt-ring-num" :class="perfTone">{{ perfScore }}</span>
      </div>

      <div class="dt-score-info">
        <div class="dt-score-head">
          <span class="dt-score-label" :class="perfTone">{{ perfLabel }}</span>
          <button
            type="button"
            class="dt-action-btn"
            :class="{ done: status === 'done' }"
            @click="refresh(true)"
          >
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
            <span>{{ status === 'spinning' ? 'Checking…' : status === 'done' ? 'Updated ✓' : 'Re-check' }}</span>
          </button>
        </div>
        <div class="dt-dim">
          {{ perfData.resourceCount }} requests · {{ perfData.totalKb }} KB
          <template v-if="checkedAt"> · {{ checkedAt }}</template>
        </div>
        <div class="dt-legend">
          <span><i class="dt-dot green" />90–100</span>
          <span><i class="dt-dot yellow" />50–89</span>
          <span><i class="dt-dot red" />0–49</span>
        </div>
      </div>
    </div>

    <div class="dt-checks">
      <div v-for="m in perfMetrics" :key="m.key" class="dt-metric-card">
        <div class="dt-metric-top">
          <span class="dt-metric-key"><i class="dt-dot" :class="m.tone" />{{ m.label }}</span>
          <span class="dt-metric-val">{{ m.valueText }}</span>
        </div>
        <div class="dt-dim">{{ m.detail }}</div>
      </div>
    </div>

    <div v-if="perfData.slowest.length" class="dt-surface">
      <span class="dt-label">Slowest Requests</span>
      <table class="dt-table">
        <tbody>
          <tr v-for="(res, idx) in perfData.slowest" :key="idx">
            <td class="dt-td-v dt-res-name" :title="res.name">{{ res.name }}</td>
            <td class="dt-td-k">{{ res.duration }} ms</td>
            <td class="dt-dim dt-td-right">{{ res.sizeKb }} KB</td>
          </tr>
        </tbody>
      </table>
    </div>

    <p class="dt-note">
      Running on local dev server (unbundled modules). Production builds typically score higher.
    </p>
  </div>
</template>

<style scoped>
.dt-score-card { flex-direction: row; align-items: center; gap: 12px; }
.dt-ring-wrap { position: relative; width: 74px; height: 74px; flex-shrink: 0; display: grid; place-items: center; }
.dt-ring-svg { width: 74px; height: 74px; transform: rotate(-90deg); }
.dt-ring-track { fill: none; stroke: var(--dt-border); stroke-width: 6; }
.dt-ring-bar { fill: none; stroke-width: 6; stroke-linecap: round; transition: stroke-dashoffset 250ms ease; }
.dt-ring-bar.green { stroke: var(--dt-green); }
.dt-ring-bar.yellow { stroke: var(--dt-yellow); }
.dt-ring-bar.red { stroke: var(--dt-red); }
.dt-ring-num { position: absolute; font-size: 20px; font-weight: 800; font-variant-numeric: tabular-nums; }
.dt-ring-num.green, .dt-score-label.green { color: var(--dt-green); }
.dt-ring-num.yellow, .dt-score-label.yellow { color: var(--dt-yellow); }
.dt-ring-num.red, .dt-score-label.red { color: var(--dt-red); }
.dt-score-info { flex: 1; display: flex; flex-direction: column; gap: 4px; }
.dt-score-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.dt-score-label { font-size: 14px; font-weight: 700; }
.dt-legend { display: flex; gap: 10px; font-size: 10.5px; color: var(--dt-muted); margin-top: 2px; }
.dt-legend span { display: inline-flex; align-items: center; gap: 4px; }
.dt-dot { display: inline-block; width: 7px; height: 7px; border-radius: 999px; }
.dt-dot.green { background: var(--dt-green); }
.dt-dot.yellow { background: var(--dt-yellow); }
.dt-dot.red { background: var(--dt-red); }
.dt-dot.muted { background: var(--dt-muted); }
.dt-metric-card { background: var(--dt-surface); border: 1px solid var(--dt-border); border-radius: 8px; padding: 7px 8px; display: flex; flex-direction: column; gap: 2px; }
.dt-metric-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.dt-metric-key { display: inline-flex; align-items: center; gap: 5px; font-size: 11.5px; font-weight: 700; }
.dt-metric-val { font: 11.5px ui-monospace, monospace; font-weight: 700; }
.dt-res-name { max-width: 210px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
