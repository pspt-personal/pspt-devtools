<script setup lang="ts">
import { computed, ref, watch } from 'vue'

const props = defineProps<{ nuxtApp: any }>()
const feedbackMsg = ref('')
let fbTimer: ReturnType<typeof setTimeout> | null = null

function flash(msg: string) {
  feedbackMsg.value = msg
  if (fbTimer) clearTimeout(fbTimer)
  fbTimer = setTimeout(() => { feedbackMsg.value = '' }, 2000)
}

async function copyInstall() {
  try {
    await navigator.clipboard?.writeText('bun add pinia @pinia/nuxt')
    flash('Copied install command ✓')
  } catch {
    flash('Copy failed')
  }
}

const piniaInstance = computed(() => props.nuxtApp?.$pinia ?? null)
const storeIds = computed<string[]>(() => {
  const stateObj = piniaInstance.value?.state?.value
  return stateObj ? Object.keys(stateObj) : []
})

const selectedStoreId = ref('')
const draftJson = ref('')
const error = ref('')

watch(
  storeIds,
  (ids) => {
    if (!ids.length) selectedStoreId.value = ''
    else if (!ids.includes(selectedStoreId.value)) selectedStoreId.value = ids[0] ?? ''
  },
  { immediate: true },
)

const activeStoreState = computed(() => {
  if (!selectedStoreId.value || !piniaInstance.value?.state?.value) return null
  return piniaInstance.value.state.value[selectedStoreId.value]
})

watch(
  [selectedStoreId, activeStoreState],
  () => {
    error.value = ''
    if (activeStoreState.value !== null && activeStoreState.value !== undefined) {
      try {
        draftJson.value = JSON.stringify(activeStoreState.value, null, 2)
      } catch (err: unknown) {
        draftJson.value = ''
        error.value = err instanceof Error ? `Cannot serialize store: ${err.message}` : 'Cannot serialize store state.'
      }
    } else {
      draftJson.value = ''
    }
  },
  { deep: true, immediate: true },
)

function applyDraft() {
  error.value = ''
  if (!selectedStoreId.value || !piniaInstance.value) return
  try {
    const parsed = JSON.parse(draftJson.value)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      error.value = 'Store state must be a JSON object.'
      return
    }
    const store = piniaInstance.value._s?.get(selectedStoreId.value)
    if (store?.$patch) store.$patch(parsed)
    else Object.assign(piniaInstance.value.state.value[selectedStoreId.value], parsed)
    flash(`Updated "${selectedStoreId.value}" ✓`)
  } catch (err: unknown) {
    error.value = err instanceof Error ? err.message : 'Invalid JSON'
  }
}

function resetStore() {
  if (!selectedStoreId.value || !piniaInstance.value) return
  const store = piniaInstance.value._s?.get(selectedStoreId.value)
  try {
    store?.$reset()
    flash(`Reset "${selectedStoreId.value}" ✓`)
  } catch {
    error.value = 'Setup stores require a custom $reset() function.'
  }
}
</script>

<template>
  <div class="dt-stack">
    <div v-if="!piniaInstance" class="dt-surface dt-uninstalled">
      <div class="dt-pop-head">
        <span class="dt-uninstalled-title">Pinia is not installed</span>
        <span class="dt-badge neutral">Optional</span>
      </div>
      <p class="dt-dim">
        <strong>What it's used for:</strong> Live inspection, JSON editing, and resetting of shared Vue/Nuxt stores.
      </p>
      <div class="dt-label">Uses packages</div>
      <div class="dt-pkg-row">
        <code class="dt-pkg">pinia</code>
        <code class="dt-pkg">@pinia/nuxt</code>
      </div>
      <div class="dt-label">Install command</div>
      <div class="dt-cmd-box">
        <code>bun add pinia @pinia/nuxt</code>
        <button type="button" class="dt-action-btn" @click="copyInstall">Copy</button>
      </div>
      <p class="dt-dim">
        Add <code>'@pinia/nuxt'</code> to <code>modules</code> in <code>nuxt.config.ts</code> and active stores will appear here automatically.
      </p>
      <div v-if="feedbackMsg" class="dt-inline-fb">{{ feedbackMsg }}</div>
    </div>

    <p v-else-if="!storeIds.length" class="dt-dim">
      Pinia is installed, but no stores have been initialized on this page yet.
    </p>

    <template v-else>
      <div class="dt-pills">
        <button
          v-for="id in storeIds"
          :key="id"
          type="button"
          class="dt-pill"
          :class="{ on: selectedStoreId === id }"
          @click="selectedStoreId = id"
        >
          {{ id }}
        </button>
      </div>

      <textarea v-model="draftJson" class="dt-textarea" rows="9" spellcheck="false" />
      <p v-if="error" class="dt-err">{{ error }}</p>

      <div class="dt-pop-actions">
        <button type="button" class="dt-btn-primary" @click="applyDraft">Apply</button>
        <button type="button" class="dt-btn-ghost" @click="resetStore">$reset()</button>
      </div>
      <div v-if="feedbackMsg" class="dt-inline-fb">{{ feedbackMsg }}</div>
    </template>
  </div>
</template>

<style scoped>
.dt-uninstalled { gap: 8px; }
.dt-uninstalled-title { font-size: 13px; font-weight: 700; }
.dt-pkg-row { display: flex; gap: 6px; flex-wrap: wrap; }
.dt-pkg { font: 11.5px ui-monospace, monospace; background: var(--dt-surface-hover); border: 1px solid var(--dt-border); padding: 2px 7px; border-radius: 6px; }
.dt-cmd-box { display: flex; align-items: center; justify-content: space-between; gap: 8px; background: var(--dt-surface-hover); border: 1px solid var(--dt-border); border-radius: 7px; padding: 6px 8px; font: 11.5px ui-monospace, monospace; }
.dt-pills { display: flex; gap: 5px; flex-wrap: wrap; }
.dt-pill { border: 1px solid var(--dt-border); background: transparent; color: var(--dt-text); font-size: 11.5px; padding: 3px 9px; border-radius: 999px; cursor: pointer; }
.dt-pill.on { background: var(--dt-accent); border-color: var(--dt-accent); color: var(--dt-accent-text); font-weight: 600; }
.dt-textarea { width: 100%; box-sizing: border-box; background: var(--dt-surface); color: var(--dt-text); border: 1px solid var(--dt-border); border-radius: 8px; padding: 8px; font: 11.5px/1.45 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; resize: vertical; }
.dt-err { color: var(--dt-red); font-size: 11.5px; margin: 0; }
</style>
