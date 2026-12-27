<script setup lang="ts">
import type { AdvCharacter } from '@advjs/types'
import type { LibraryCharacterSummary, StudioLibrary } from '../utils/studioLibrary'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { useProjectContent } from '../composables/useProjectContent'
import { showAlert } from '../composables/useStudioOverlay'
import { useAuthStore } from '../stores/useAuthStore'
import { importLibraryCharacter, saveLibraryCharacter } from '../utils/characterLibrary'
import { isStudioContentConflict } from '../utils/projectContentMutation'
import { getCurrentProjectId } from '../utils/projectScope'
import { StudioLibraryError } from '../utils/studioLibrary'
import { showToast } from '../utils/toast'
import { SButton, SContent, SHeader, SIcon, SListHeader, SListItem, SModal, SSpinner, SToolbar } from './ui'

const props = defineProps<{ library: StudioLibrary, characters: AdvCharacter[], hasDraft: boolean }>()
const emit = defineEmits<{ close: [] }>()
const { t } = useI18n()
const router = useRouter()
const auth = useAuthStore()
const { getFs, reload } = useProjectContent()
const entries = ref<LibraryCharacterSummary[]>()
const byId = computed(() => new Map(entries.value?.map(item => [item.id, item])))
const busy = ref(false)
const error = ref('')
let active = true

onBeforeUnmount(() => {
  active = false
})
watch([() => auth.userId, getCurrentProjectId], () => {
  active = false
  emit('close')
}, { flush: 'sync' })
onMounted(() => {
  if (auth.isLoggedIn)
    void run()
})

async function confirmReplacement(action: 'save' | 'import', name: string, id: string) {
  const { role } = await showAlert({
    header: t(action === 'save' ? 'library.update' : 'library.import'),
    message: t(action === 'save' ? 'library.replaceCloud' : 'library.replaceLocal', { name, id }),
    buttons: [
      { text: t('common.cancel'), role: 'cancel' },
      { text: t('common.confirm'), role: 'confirm' },
    ],
  })
  return role === 'confirm'
}

async function run(action?: 'save' | 'import', id?: string) {
  if (busy.value)
    return
  busy.value = true
  error.value = ''
  try {
    if (!action || !id) {
      entries.value = undefined
      entries.value = await props.library.listCharacters()
      return
    }
    const fs = getFs()
    if (!fs || !entries.value)
      return
    function assertCurrent() {
      if (!active || fs !== getFs() || props.hasDraft)
        throw new Error('ADV_STUDIO_CONTENT_SCOPE_CHANGED')
    }
    const transfer = { fs, library: props.library, assertCurrent, confirm: (name: string) => confirmReplacement(action, name, id) }
    const entry = byId.value.get(id)
    if (action === 'save') {
      const saved = await saveLibraryCharacter(transfer, id, entry)
      if (active && saved) {
        entries.value = [saved, ...entries.value.filter(item => item.id !== id)]
        await showToast(t('library.saved', { name: saved.name }))
      }
    }
    else if (entry && await importLibraryCharacter(transfer, entry)) {
      await reload()
      if (active)
        await showToast(t('library.imported', { name: entry.name }))
    }
  }
  catch (cause) {
    if (cause instanceof StudioLibraryError && cause.status === 409) {
      entries.value = undefined
      error.value = t('library.conflict')
    }
    else if (cause instanceof StudioLibraryError && cause.status === 413) {
      error.value = t('library.limit')
    }
    else {
      error.value = t(isStudioContentConflict(cause) ? 'contentEditor.fileChanged' : 'library.failed')
    }
  }
  finally {
    busy.value = false
  }
}

function login() {
  emit('close')
  void router.push({ path: '/login', query: { returnTo: '/tabs/workspace/characters' } })
}
</script>

<template>
  <SModal open :title="t('library.title')" @close="emit('close')">
    <SHeader>
      <SToolbar :title="t('library.title')">
        <template #end>
          <SButton v-if="auth.isLoggedIn" variant="icon" :disabled="busy" :aria-label="t('library.refresh')" @click="run()">
            <SIcon icon="refresh" />
          </SButton>
          <SButton variant="icon" :aria-label="t('library.close')" @click="emit('close')">
            <SIcon icon="close" />
          </SButton>
        </template>
      </SToolbar>
    </SHeader>
    <SContent class="library" :aria-busy="busy">
      <p class="note">
        {{ t('library.scope') }}
      </p>
      <SButton v-if="!auth.isLoggedIn" class="login" @click="login">
        {{ t('login.signInWithYunlefun') }}
      </SButton>
      <template v-else>
        <p v-if="error" class="note error" role="alert">
          {{ error }}
        </p>
        <p v-if="hasDraft" class="note" role="status">
          {{ t('library.draft') }}
        </p>
        <SSpinner v-if="busy && !entries" />
        <template v-if="entries">
          <SListHeader>{{ t('library.cloud', { name: auth.displayName }) }}</SListHeader>
          <p v-if="!entries.length" class="note">
            {{ t('library.empty') }}
          </p>
          <SListItem v-for="item in entries" :key="item.id" :title="item.name" :subtitle="item.id" :interactive="false">
            <template #trailing>
              <SButton variant="outline" :disabled="busy || hasDraft || !getFs()" @click="run('import', item.id)">
                {{ t('library.import') }}
              </SButton>
            </template>
          </SListItem>
          <SListHeader>{{ t('library.local') }}</SListHeader>
          <p v-if="!getFs() || !characters.length" class="note">
            {{ t(getFs() ? 'workspace.noCharacters' : 'library.open') }}
          </p>
          <SListItem v-for="item in characters" v-else :key="item.id" :title="item.name" :subtitle="item.id" :interactive="false">
            <template #trailing>
              <SButton variant="secondary" :disabled="busy || hasDraft" @click="run('save', item.id)">
                {{ t(byId.has(item.id) ? 'library.update' : 'library.save') }}
              </SButton>
            </template>
          </SListItem>
        </template>
      </template>
    </SContent>
  </SModal>
</template>

<style scoped>
.library {
  overflow-wrap: anywhere;
  padding-bottom: var(--adv-space-md);
}

.note,
.login {
  margin: var(--adv-space-sm) var(--adv-space-md);
}

.note {
  color: var(--adv-text-secondary);
  font-size: var(--adv-font-body-sm);
  line-height: 1.6;
}

.error {
  color: var(--adv-danger);
}
</style>
