<script setup lang="ts">
import { computed, ref } from 'vue'
import { DEVTOOLS_CONFIG } from '../../../config'

type CheckStatus = 'pass' | 'warn' | 'fail'

interface SecurityResult {
  id: string
  category: 'XSS' | 'CSRF' | 'Headers' | 'Cookies' | 'Links' | 'Transport'
  label: string
  status: CheckStatus
  detail: string
}

const emit = defineEmits<{
  (e: 'status', payload: { passed: number; total: number; scanned: boolean }): void
}>()

const hasScanned = ref(false)
const scanning = ref(false)
const scannedAt = ref('')
const results = ref<SecurityResult[]>([])

const passedCount = computed(() => results.value.filter((r) => r.status === 'pass').length)
const warnCount = computed(() => results.value.filter((r) => r.status === 'warn').length)
const failCount = computed(() => results.value.filter((r) => r.status === 'fail').length)

const scoreTone = computed(() => {
  if (failCount.value > 0) return 'red'
  if (warnCount.value > 0) return 'yellow'
  return 'green'
})

async function runScan() {
  scanning.value = true
  const checks: SecurityResult[] = []

  // 1. Fetch HTTP security headers from local server endpoint
  let headers: Record<string, string | null> = {}
  try {
    const path = `${window.location.pathname}${window.location.search}`
    const res = await fetch(`/${DEVTOOLS_CONFIG.routePrefix}/security-headers?path=${encodeURIComponent(path)}`)
    const data = (await res.json()) as { headers?: Record<string, string | null> }
    headers = data.headers ?? {}
  } catch {
    headers = {}
  }

  // 2. XSS Sinks (inline event handlers + javascript: hrefs)
  const inlineHandlers = document.querySelectorAll(
    '[onclick],[onerror],[onload],[onmouseover],[onfocus],[onsubmit],[onchange]',
  ).length
  const jsLinks = document.querySelectorAll('a[href^="javascript:" i], area[href^="javascript:" i]').length
  checks.push({
    id: 'xss-inline',
    category: 'XSS',
    label: 'Inline Event Handlers & javascript: URIs',
    status: inlineHandlers === 0 && jsLinks === 0 ? 'pass' : 'fail',
    detail:
      inlineHandlers === 0 && jsLinks === 0
        ? 'No inline JS handlers or javascript: links found.'
        : `Found ${inlineHandlers} inline handler(s) and ${jsLinks} javascript: link(s).`,
  })

  // 3. CSRF Protection on forms / meta tags
  const forms = Array.from(document.querySelectorAll('form'))
  const formsMissingToken = forms.filter(
    (f) => !f.querySelector('input[name*="csrf" i], input[name*="xsrf" i], input[name*="token" i]'),
  ).length
  const hasCsrfMeta = Boolean(
    document.head.querySelector('meta[name*="csrf" i], meta[name*="xsrf" i]'),
  )
  checks.push({
    id: 'csrf-forms',
    category: 'CSRF',
    label: 'CSRF Tokens (Forms / Meta)',
    status:
      forms.length === 0 || formsMissingToken === 0 || hasCsrfMeta ? 'pass' : 'warn',
    detail:
      forms.length === 0
        ? 'No <form> elements on this page.'
        : hasCsrfMeta
          ? 'CSRF meta token detected in <head>.'
          : formsMissingToken === 0
            ? `All ${forms.length} form(s) contain a token input.`
            : `${formsMissingToken} of ${forms.length} form(s) missing a hidden CSRF input.`,
  })

  // 4. Security Headers
  const headerChecks: Array<{ key: string; label: string; severity: 'warn' | 'fail'; expected?: string }> = [
    { key: 'content-security-policy', label: 'Content-Security-Policy', severity: 'warn' },
    { key: 'x-frame-options', label: 'X-Frame-Options', severity: 'warn' },
    { key: 'x-content-type-options', label: 'X-Content-Type-Options', severity: 'warn', expected: 'nosniff' },
    { key: 'referrer-policy', label: 'Referrer-Policy', severity: 'warn' },
    { key: 'strict-transport-security', label: 'Strict-Transport-Security (HSTS)', severity: 'warn' },
  ]
  for (const hc of headerChecks) {
    const val = headers[hc.key]
    const ok = hc.expected ? val?.toLowerCase() === hc.expected : Boolean(val)
    checks.push({
      id: `hdr-${hc.key}`,
      category: 'Headers',
      label: hc.label,
      status: ok ? 'pass' : hc.severity,
      detail: val ? `Value: ${val}` : 'Missing on response.',
    })
  }

  // 5. JS-visible cookies (non-HttpOnly check)
  const visibleCookies = document.cookie
    .split(';')
    .map((c) => c.trim().split('=')[0])
    .filter((name): name is string => Boolean(name))
  checks.push({
    id: 'cookies-httponly',
    category: 'Cookies',
    label: 'JS-Readable Cookies',
    status: visibleCookies.length === 0 ? 'pass' : 'warn',
    detail:
      visibleCookies.length === 0
        ? 'No cookies exposed to document.cookie.'
        : `Readable by JS (${visibleCookies.join(', ')}). Confirm none hold session tokens.`,
  })

  // 6. Reverse tabnabbing (target="_blank" without rel="noopener")
  const unsafeBlank = Array.from(document.querySelectorAll('a[target="_blank"]')).filter((a) => {
    const rel = (a.getAttribute('rel') || '').toLowerCase()
    return !rel.includes('noopener') && !rel.includes('noreferrer')
  }).length
  checks.push({
    id: 'links-tabnab',
    category: 'Links',
    label: 'External target="_blank" Safety',
    status: unsafeBlank === 0 ? 'pass' : 'warn',
    detail:
      unsafeBlank === 0
        ? 'All target="_blank" links include noopener/noreferrer.'
        : `${unsafeBlank} link(s) use target="_blank" without rel="noopener".`,
  })

  // 7. Mixed content check (http:// assets on https:// page)
  const isHttps = window.location.protocol === 'https:'
  const mixedAssets = isHttps
    ? document.querySelectorAll('img[src^="http://"], script[src^="http://"], iframe[src^="http://"]').length
    : 0
  checks.push({
    id: 'mixed-content',
    category: 'Transport',
    label: 'Mixed Content (HTTP on HTTPS)',
    status: mixedAssets === 0 ? 'pass' : 'fail',
    detail: isHttps
      ? mixedAssets === 0
        ? 'No insecure HTTP subresources found.'
        : `${mixedAssets} insecure HTTP resource(s) loaded on HTTPS page.`
      : 'Skipped (running on HTTP localhost).',
  })

  results.value = checks
  hasScanned.value = true
  scanning.value = false
  scannedAt.value = new Date().toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })

  emit('status', {
    passed: passedCount.value,
    total: results.value.length,
    scanned: true,
  })
}
</script>

<template>
  <div class="dt-stack">
    <!-- Idle State: Nothing runs until user clicks Start -->
    <div v-if="!hasScanned" class="dt-surface dt-sec-idle">
      <div class="dt-sec-title">Automated Security Scan</div>
      <p class="dt-dim">
        Runs live checks against the current page for XSS sinks, CSRF form tokens, HTTP security
        headers, JS-readable cookies, unsafe <code>_blank</code> links, and mixed content.
      </p>
      <div class="dt-pop-actions">
        <button type="button" class="dt-btn-primary" :disabled="scanning" @click="runScan">
          {{ scanning ? 'Scanning…' : 'Start Security Scan' }}
        </button>
      </div>
    </div>

    <!-- Results State -->
    <template v-else>
      <div class="dt-surface">
        <div class="dt-pop-head">
          <div class="dt-sec-summary">
            <span class="dt-badge" :class="scoreTone">
              {{ passedCount }}/{{ results.length }} passed
            </span>
            <span class="dt-dim">
              {{ warnCount }} warn · {{ failCount }} fail
              <template v-if="scannedAt"> · {{ scannedAt }}</template>
            </span>
          </div>
          <button type="button" class="dt-action-btn" :disabled="scanning" @click="runScan">
            {{ scanning ? 'Scanning…' : 'Re-scan' }}
          </button>
        </div>
      </div>

      <div class="dt-stack">
        <div v-for="r in results" :key="r.id" class="dt-sec-row">
          <span
            class="dt-sec-icon"
            :class="r.status === 'pass' ? 'dt-ok' : r.status === 'fail' ? 'dt-fail' : 'dt-warn'"
          >
            {{ r.status === 'pass' ? '✓' : r.status === 'fail' ? '✕' : '!' }}
          </span>
          <div class="dt-sec-body">
            <div class="dt-sec-head">
              <span class="dt-check-name">{{ r.label }}</span>
              <span class="dt-badge neutral">{{ r.category }}</span>
            </div>
            <div class="dt-dim">{{ r.detail }}</div>
          </div>
        </div>
      </div>

      <p class="dt-note">
        Headers reflect the local dev server. Rate limiting, server-side RBAC, and SQLi checks
        should still be verified against your deployed API.
      </p>
    </template>
  </div>
</template>

<style scoped>
.dt-sec-idle { gap: 8px; }
.dt-sec-title { font-size: 13px; font-weight: 700; }
.dt-sec-summary { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dt-sec-row {
  display: flex;
  gap: 8px;
  align-items: flex-start;
  background: var(--dt-surface);
  border: 1px solid var(--dt-border);
  border-radius: 8px;
  padding: 7px 9px;
}
.dt-sec-icon { font-weight: 800; font-size: 12px; width: 14px; text-align: center; flex-shrink: 0; }
.dt-sec-body { flex: 1; display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.dt-sec-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
</style>
