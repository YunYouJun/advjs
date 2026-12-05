<script setup lang="ts">
import type { AdvCharacter } from '@advjs/types'
import type { ChatMessage } from '../stores/useChatStore'
import type { GroupChatMessage } from '../stores/useGroupChatStore'
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import ChatHistorySearch from '../components/ChatHistorySearch.vue'
import ChatInputBar from '../components/ChatInputBar.vue'
import LayoutPage from '../components/common/LayoutPage.vue'
import MarkdownMessage from '../components/MarkdownMessage.vue'
import MessageActions from '../components/MessageActions.vue'
import RetryButton from '../components/RetryButton.vue'
import SnapshotTree from '../components/SnapshotTree.vue'
import { studioIcons } from '../components/ui/icons'
import SButton from '../components/ui/SButton.vue'
import SEmpty from '../components/ui/SEmpty.vue'
import SIcon from '../components/ui/SIcon.vue'
import VirtualMessageList from '../components/VirtualMessageList.vue'
import { useProjectContent } from '../composables/useProjectContent'
import { showActionSheet, showAlert, showToast } from '../composables/useStudioOverlay'
import { useWorldContext } from '../composables/useWorldContext'
import { useAiSettingsStore } from '../stores/useAiSettingsStore'
import { useCharacterChatStore } from '../stores/useCharacterChatStore'
import { useCharacterMemoryStore } from '../stores/useCharacterMemoryStore'
import { useGroupChatStore } from '../stores/useGroupChatStore'
import { useSettingsStore } from '../stores/useSettingsStore'
import { useStudioStore } from '../stores/useStudioStore'
import { useViewModeStore } from '../stores/useViewModeStore'
import { formatChatTime, getCharacterInitials, getMoodEmoji, getValidAvatarUrl } from '../utils/chatUtils'
import { uploadToCloud } from '../utils/cloudSync'
import { downloadAsFile } from '../utils/fs'
import { resolveCharacterTtsSettings } from '../utils/resolveAiConfig'
import { ttsSpeak, ttsStop } from '../utils/ttsClient'
import '../styles/chat.css'
import '../styles/group-chat.css'

type LayoutPageInstance = InstanceType<typeof LayoutPage>

const SAFE_FILENAME_RE = /[^a-z0-9\u4E00-\u9FFF]+/g
const TRIM_UNDERSCORE_RE = /^_|_$/g

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const groupChatStore = useGroupChatStore()
const { characters } = useProjectContent()
const { worldContext } = useWorldContext()
const viewModeStore = useViewModeStore()
const memoryStore = useCharacterMemoryStore()
const studioStore = useStudioStore()
const settingsStore = useSettingsStore()
const aiSettingsStore = useAiSettingsStore()
const characterChatStore = useCharacterChatStore()

// --- TTS state ---
const ttsPlayingIndex = ref(-1)
const ttsGeneratingIndex = ref(-1)

onUnmounted(() => ttsStop())

async function handleGroupTtsPlay(msg: { characterId?: string, content: string }, visibleIdx: number) {
  if (ttsPlayingIndex.value === visibleIdx) {
    ttsStop()
    ttsPlayingIndex.value = -1
    return
  }

  ttsStop()
  ttsPlayingIndex.value = visibleIdx

  try {
    ttsGeneratingIndex.value = visibleIdx
    const override = msg.characterId ? characterChatStore.getAiOverride(msg.characterId) : undefined
    const settings = resolveCharacterTtsSettings(aiSettingsStore.config, override)
    await ttsSpeak(msg.content, settings)
    ttsGeneratingIndex.value = -1
  }
  catch (err) {
    ttsGeneratingIndex.value = -1
    showToast({
      message: err instanceof Error ? err.message : t('world.ttsGenerateFailed'),
      duration: 2500,
      position: 'top',
      color: 'danger',
    })
  }
  finally {
    ttsPlayingIndex.value = -1
  }
}

const characterMap = computed(() => {
  const m = new Map<string, AdvCharacter>()
  for (const c of characters.value)
    m.set(c.id, c)
  return m
})

function getParticipantMood(characterId: string): string {
  const mem = memoryStore.getMemory(characterId)
  return mem?.emotionalState.mood ? getMoodEmoji(mem.emotionalState.mood) : ''
}

function getEffectiveWorldContext(): string {
  return viewModeStore.getEffectiveWorldContext(worldContext.value)
}

const inputText = ref('')
const layoutPageRef = ref<LayoutPageInstance | null>(null)
const showSearch = ref(false)

// Virtual message list ref
const virtualListRef = ref<InstanceType<any> | null>(null)

const roomId = computed(() => route.params.roomId as string)

const room = computed(() => {
  return groupChatStore.getRoom(roomId.value)
})

const allMessages = computed(() => {
  return room.value?.messages || []
})

// Keep backward-compat alias for template
const messages = allMessages

// Connect SContent scroll element to VirtualMessageList
watch([layoutPageRef, virtualListRef], async ([page, list]) => {
  if (!page?.contentRef || !list)
    return
  await nextTick()
  const scrollEl = await page.contentRef.getScrollElement?.()
  if (scrollEl)
    list.setScrollElement(scrollEl)
}, { immediate: true })

const participants = computed(() => {
  if (!room.value)
    return []
  return characters.value.filter(c => room.value!.participantIds.includes(c.id))
})

/** Map character ID to its index for coloring */
const participantIndexMap = computed(() => {
  const map = new Map<string, number>()
  if (room.value) {
    room.value.participantIds.forEach((id, index) => {
      map.set(id, index % 6)
    })
  }
  return map
})

function getColorIndex(characterId?: string): number {
  if (!characterId)
    return 0
  return participantIndexMap.value.get(characterId) ?? 0
}

function getAvatarInitial(name?: string): string {
  if (!name)
    return '?'
  return name.charAt(0)
}

// Auto-read: when group AI finishes responding, auto-play TTS for the last character message
watch(() => groupChatStore.isLoading, (newVal, oldVal) => {
  if (oldVal && !newVal && aiSettingsStore.config.ttsAutoRead) {
    const msgs = allMessages.value
    if (msgs.length > 0) {
      const lastMsg = msgs.at(-1)
      if (lastMsg?.role === 'character' && lastMsg.content) {
        handleGroupTtsPlay(lastMsg, msgs.length - 1)
      }
    }
  }
})

function goBack() {
  router.push('/tabs/world')
}

async function send() {
  const text = inputText.value.trim()
  if (!text || !room.value)
    return

  inputText.value = ''
  groupChatStore.sendPlayerMessage(
    roomId.value,
    text,
    characters.value,
    getEffectiveWorldContext(),
  )
}

async function continueTurn() {
  if (!room.value)
    return
  groupChatStore.generateNextTurn(
    roomId.value,
    characters.value,
    getEffectiveWorldContext(),
  )
}

async function confirmDelete() {
  await showAlert({
    header: t('world.deleteGroupChat'),
    message: t('world.deleteGroupChatMessage'),
    buttons: [
      { text: t('common.cancel'), role: 'cancel' },
      {
        text: t('common.ok'),
        role: 'destructive',
        handler: () => {
          groupChatStore.deleteRoom(roomId.value)
          router.push('/tabs/world')
        },
      },
    ],
  })
}

// --- Search ---

function handleSearchJump(index: number) {
  // With virtual scrolling, just scroll to the absolute index
  virtualListRef.value?.scrollToIndex(index)
}

// --- Export ---

async function handleExport() {
  if (allMessages.value.length === 0)
    return
  const roomName = room.value?.name || roomId.value
  const { data } = await showActionSheet<'advmd' | 'markdown' | 'html'>({
    header: t('world.exportTitle'),
    buttons: [
      { text: t('world.exportAdvMd'), data: 'advmd' },
      { text: t('world.exportMarkdown'), data: 'markdown' },
      { text: t('world.exportHtml'), data: 'html' },
      { text: t('common.cancel'), role: 'cancel' },
    ],
  })
  if (data === 'advmd')
    await exportGroupAsAdvMd(roomName)
  else if (data === 'markdown')
    await exportGroupAsMarkdown(roomName)
  else if (data === 'html')
    await exportGroupAsHtml(roomName)
}

function getSpeakerName(msg: { role: string, characterName?: string }): string {
  if (msg.role === 'user')
    return t('systemPrompt.player')
  return msg.characterName || t('world.viewModeCharacter')
}

function groupConversationToAdvMd(roomName: string): string {
  const lines: string[] = [
    '---',
    `plotSummary: ${t('world.groupChats')} - ${roomName}`,
    '---',
    '',
  ]
  for (const msg of allMessages.value) {
    lines.push(`@${getSpeakerName(msg)}`)
    lines.push(msg.content)
    lines.push('')
  }
  return lines.join('\n')
}

function groupConversationToMarkdown(roomName: string): string {
  const lines: string[] = [
    `# Group Chat: ${roomName}`,
    '',
    `> ${new Date().toLocaleDateString()}`,
    '',
  ]
  for (const msg of allMessages.value) {
    const speaker = getSpeakerName(msg)
    const time = new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    lines.push(`**${speaker}** (${time}):`)
    lines.push('')
    lines.push(msg.content)
    lines.push('')
  }
  return lines.join('\n')
}

async function exportGroupAsAdvMd(roomName: string) {
  const content = groupConversationToAdvMd(roomName)
  const safeName = roomName.toLowerCase().replace(SAFE_FILENAME_RE, '_').replace(TRIM_UNDERSCORE_RE, '')
  await saveExportedFile(`adv/chapters/group-${safeName}.adv.md`, content)
}

async function exportGroupAsMarkdown(roomName: string) {
  const content = groupConversationToMarkdown(roomName)
  const safeName = roomName.toLowerCase().replace(SAFE_FILENAME_RE, '_').replace(TRIM_UNDERSCORE_RE, '')
  downloadAsFile(content, `group-${safeName}.md`)
  showToast({
    message: t('world.exportSuccess'),
    duration: 2000,
    position: 'top',
  })
}

async function exportGroupAsHtml(roomName: string) {
  const { groupChatToHtml } = await import('../utils/conversationHtml')
  const html = groupChatToHtml(allMessages.value, roomName, {
    title: roomName,
    theme: 'dark',
    projectName: studioStore.currentProject?.name,
  })
  const safeName = roomName.toLowerCase().replace(SAFE_FILENAME_RE, '_').replace(TRIM_UNDERSCORE_RE, '')
  downloadAsFile(html, `group-${safeName}.html`, 'text/html;charset=utf-8')
  showToast({
    message: t('world.exportSuccess'),
    duration: 2000,
    position: 'top',
  })
}

async function saveExportedFile(filename: string, content: string) {
  const project = studioStore.currentProject
  try {
    const { getFs } = useProjectContent()
    const fs = getFs()
    if (fs) {
      await fs.writeFile(filename, content)
    }
    else if (project?.source === 'cos' && project.cosPrefix) {
      await uploadToCloud(settingsStore.cos, `${project.cosPrefix}${filename}`, content)
    }
    else {
      downloadAsFile(content, filename.split('/').pop() || 'export.md')
    }
    showToast({
      message: t('world.exportSavedTo', { file: filename }),
      duration: 2000,
      position: 'top',
      color: 'success',
    })
  }
  catch {
    showToast({
      message: t('world.exportFailed'),
      duration: 2000,
      position: 'top',
      color: 'danger',
    })
  }
}

// --- Message Actions ---

async function copyGroupMessage(content: string) {
  try {
    await navigator.clipboard.writeText(content)
    showToast({
      message: t('chat.messageCopied'),
      duration: 1500,
      position: 'top',
    })
  }
  catch {
    showToast({
      message: t('chat.copyFailed'),
      duration: 1500,
      position: 'top',
      color: 'danger',
    })
  }
}

function deleteGroupMessage(timestamp: number) {
  groupChatStore.deleteMessage(roomId.value, timestamp)
}

function handleRegenerateGroupMessage(timestamp: number) {
  if (!room.value)
    return
  // Delete the message and regenerate
  groupChatStore.deleteMessage(roomId.value, timestamp)
  groupChatStore.generateNextTurn(
    roomId.value,
    participants.value,
    getEffectiveWorldContext(),
  )
}

function handleRetryGroupMessage(timestamp: number) {
  if (!room.value)
    return
  groupChatStore.retryFromMessage(
    roomId.value,
    timestamp,
    participants.value,
    getEffectiveWorldContext(),
  )
}

/** When the input is focused (keyboard opens on mobile), scroll to bottom */
function scrollToBottomOnFocus() {
  setTimeout(() => {
    virtualListRef.value?.scrollToBottom()
  }, 300) // Wait for keyboard animation
}

function handleGroupFeedback(msg: GroupChatMessage, type: 'up' | 'down') {
  groupChatStore.setMessageFeedback(roomId.value, msg.timestamp, type)
}

// --- Snapshot helpers ---

const showSnapshots = ref(false)
const snapshotView = ref<'list' | 'tree'>('list')

const snapshotList = computed(() => groupChatStore.getRoomSnapshots(roomId.value))

async function handleCreateSnapshot() {
  const snap = groupChatStore.createRoomSnapshot(roomId.value)
  if (snap) {
    showToast({
      message: t('world.snapshotCreated'),
      duration: 1500,
      position: 'top',
      color: 'success',
    })
  }
}

async function handleRestoreSnapshot(snapshotId: string) {
  await showAlert({
    header: t('world.restoreSnapshot'),
    message: t('world.restoreSnapshotConfirm'),
    buttons: [
      { text: t('common.cancel'), role: 'cancel' },
      {
        text: t('common.ok'),
        handler: () => {
          groupChatStore.restoreRoomSnapshot(roomId.value, snapshotId)
        },
      },
    ],
  })
}

async function handleDeleteSnapshot(snapshotId: string) {
  await showAlert({
    header: t('world.deleteSnapshot'),
    message: t('world.deleteSnapshotConfirm'),
    buttons: [
      { text: t('common.cancel'), role: 'cancel' },
      {
        text: t('common.clear'),
        role: 'destructive',
        handler: () => {
          groupChatStore.deleteRoomSnapshot(roomId.value, snapshotId)
        },
      },
    ],
  })
}
</script>

<template>
  <LayoutPage ref="layoutPageRef" :title="room?.name || roomId">
    <template #start>
      <SButton variant="icon" size="sm" :aria-label="t('common.back')" @click="goBack">
        <SIcon :icon="studioIcons.arrowBack" />
      </SButton>
    </template>
    <template #end>
      <SButton variant="icon" size="sm" :aria-label="t('common.search')" @click="showSearch = !showSearch">
        <SIcon :icon="studioIcons.search" />
      </SButton>
      <SButton variant="icon" size="sm" :aria-label="t('world.exportTitle')" :disabled="allMessages.length === 0" @click="handleExport">
        <SIcon :icon="studioIcons.download" />
      </SButton>
      <SButton variant="icon" size="sm" :aria-label="t('world.snapshots')" @click="showSnapshots = !showSnapshots">
        <SIcon :icon="studioIcons.camera" />
      </SButton>
      <SButton variant="icon" size="sm" class="toolbar-btn--danger" :aria-label="t('world.deleteGroupChat')" @click="confirmDelete">
        <SIcon :icon="studioIcons.trash" />
      </SButton>
    </template>

    <template #header-extra>
      <!-- Search panel -->
      <ChatHistorySearch
        v-if="showSearch"
        :messages="(allMessages as any)"
        @jump-to="handleSearchJump"
        @close="showSearch = false"
      />

      <!-- Snapshot panel (collapsible) -->
      <div v-if="showSnapshots" class="snapshot-panel">
        <div class="snapshot-panel__header">
          <span>📸 {{ t('world.snapshots') }}</span>
          <div class="snapshot-panel__controls">
            <div class="snapshot-view-toggle">
              <button
                class="snapshot-view-btn"
                :class="{ 'snapshot-view-btn--active': snapshotView === 'list' }"
                @click="snapshotView = 'list'"
              >
                {{ t('world.snapshotListView') }}
              </button>
              <button
                class="snapshot-view-btn"
                :class="{ 'snapshot-view-btn--active': snapshotView === 'tree' }"
                @click="snapshotView = 'tree'"
              >
                {{ t('world.snapshotTreeView') }}
              </button>
            </div>
            <SButton
              variant="secondary"
              size="sm"
              :disabled="allMessages.length === 0"
              @click="handleCreateSnapshot"
            >
              + {{ t('world.createSnapshot') }}
            </SButton>
          </div>
        </div>

        <!-- Tree view -->
        <SnapshotTree
          v-if="snapshotView === 'tree'"
          :snapshots="snapshotList"
          :active-snapshot-id="groupChatStore.activeSnapshotId.get(roomId)"
          @restore="handleRestoreSnapshot"
          @delete="handleDeleteSnapshot"
        />

        <!-- List view (original) -->
        <template v-else>
          <div v-if="snapshotList.length === 0" class="snapshot-empty">
            {{ t('world.noSnapshots') }}
          </div>
          <div v-else class="snapshot-list">
            <div
              v-for="snap in snapshotList"
              :key="snap.id"
              class="snapshot-item"
            >
              <div class="snapshot-item__info">
                <div class="snapshot-item__label">
                  {{ snap.label }}
                </div>
                <div class="snapshot-item__meta">
                  {{ formatChatTime(snap.createdAt) }} · {{ snap.messages.length }} {{ t('world.snapshotMessages') }}
                </div>
              </div>
              <div class="snapshot-item__actions">
                <SButton variant="outline" size="sm" @click="handleRestoreSnapshot(snap.id)">
                  {{ t('world.restoreSnapshot') }}
                </SButton>
                <SButton variant="danger" size="sm" @click="handleDeleteSnapshot(snap.id)">
                  ✕
                </SButton>
              </div>
            </div>
          </div>
        </template>
      </div>
    </template>

    <!-- Participant Status Bar -->
    <div v-if="room?.participantIds?.length" class="gc-participants">
      <button
        v-for="pid in room.participantIds"
        :key="pid"
        class="gc-participant-chip"
        @click="router.push(`/tabs/world/chat/${pid}`)"
      >
        <img
          v-if="getValidAvatarUrl(characterMap.get(pid)?.avatar)"
          :src="getValidAvatarUrl(characterMap.get(pid)?.avatar)"
          class="gc-chip-avatar"
          alt=""
        >
        <span v-else class="gc-chip-initials">
          {{ getCharacterInitials(characterMap.get(pid)?.name) }}
        </span>
        <span class="gc-chip-name">{{ characterMap.get(pid)?.name || pid }}</span>
        <span v-if="getParticipantMood(pid)" class="gc-chip-mood">{{ getParticipantMood(pid) }}</span>
      </button>
    </div>

    <div class="group-messages-container">
      <!-- Room not found fallback -->
      <SEmpty
        v-if="!room"
        title="⚠️"
        :description="t('world.noGroupChats')"
      >
        <template #icon>
          <SIcon :icon="studioIcons.alertCircle" />
        </template>
        <template #action>
          <SButton variant="outline" size="sm" @click="router.push('/tabs/world')">
            {{ t('common.back') }}
          </SButton>
        </template>
      </SEmpty>

      <!-- Empty state -->
      <SEmpty
        v-else-if="messages.length === 0 && !groupChatStore.isLoading"
        :description="t('world.groupChatPlaceholder')"
      />

      <!-- Load earlier messages button -->

      <VirtualMessageList
        v-if="room && allMessages.length > 0"
        ref="virtualListRef"
        :messages="allMessages"
        :estimate-size="86"
        :is-streaming="groupChatStore.isLoading"
      >
        <template #message="{ message: msg, index }">
          <div
            class="group-message"
            :class="[msg.role]"
          >
            <!-- Character message header -->
            <div v-if="msg.role === 'character'" class="group-message-header">
              <div
                class="group-avatar"
                :class="`group-avatar--${getColorIndex(msg.characterId)}`"
              >
                {{ getAvatarInitial(msg.characterName) }}
              </div>
              <span
                class="group-speaker-name"
                :class="`group-speaker-name--${getColorIndex(msg.characterId)}`"
              >
                {{ msg.characterName }}
              </span>
            </div>

            <div class="group-bubble" :class="{ 'bubble--error': msg.error }">
              <MarkdownMessage v-if="msg.role === 'character'" :content="msg.content" />
              <template v-else>
                {{ msg.content }}
              </template>
              <RetryButton v-if="msg.error" :error="msg.error" @retry="handleRetryGroupMessage(msg.timestamp)" />
            </div>
            <div class="group-time">
              {{ formatChatTime(msg.timestamp) }}
              <button
                v-if="msg.role === 'character' && aiSettingsStore.config.ttsProvider !== 'none'"
                class="tts-btn"
                :class="{
                  'tts-btn--playing': ttsPlayingIndex === index,
                  'tts-btn--generating': ttsGeneratingIndex === index,
                }"
                :aria-label="ttsPlayingIndex === index ? t('world.ttsStop') : t('world.ttsPlay')"
                :disabled="ttsGeneratingIndex === index"
                @click="handleGroupTtsPlay(msg, index)"
              >
                <SIcon :icon="ttsPlayingIndex === index ? studioIcons.volumeMute : studioIcons.volumeHigh" />
              </button>
            </div>
            <MessageActions
              :message="{ role: msg.role === 'character' ? 'assistant' : 'user', content: msg.content, timestamp: msg.timestamp } as ChatMessage"
              :is-last="msg.role === 'character' && index === allMessages.length - 1"
              :is-loading="groupChatStore.isLoading"
              :show-edit="false"
              :feedback="msg.feedback"
              @copy="copyGroupMessage(msg.content)"
              @delete="deleteGroupMessage(msg.timestamp)"
              @regenerate="handleRegenerateGroupMessage(msg.timestamp)"
              @feedback-up="handleGroupFeedback(msg, 'up')"
              @feedback-down="handleGroupFeedback(msg, 'down')"
            />
          </div>
        </template>

        <template #footer>
          <!-- Thinking indicator -->
          <Transition name="group-msg">
            <div v-if="groupChatStore.isLoading" class="group-thinking">
              <template v-if="groupChatStore.selectingSpeaker">
                {{ t('world.selectingSpeaker') }}
              </template>
              <template v-else-if="groupChatStore.currentSpeakerName">
                {{ t('world.speakerThinking', { name: groupChatStore.currentSpeakerName }) }}
              </template>
              <div class="group-thinking-dot">
                <span />
                <span />
                <span />
              </div>
            </div>
          </Transition>
        </template>
      </VirtualMessageList>
    </div>

    <template #footer>
      <ChatInputBar
        v-model="inputText"
        :placeholder="t('world.groupChatPlaceholder')"
        :disabled="!room"
        :is-loading="groupChatStore.isLoading"
        @send="send"
        @stop="groupChatStore.stopGeneration()"
        @focus="scrollToBottomOnFocus"
      >
        <template #prepend>
          <button
            class="group-continue-btn"
            :disabled="groupChatStore.isLoading || participants.length === 0"
            @click="continueTurn"
          >
            {{ t('world.continueChat') }}
          </button>
        </template>
      </ChatInputBar>
    </template>
  </LayoutPage>
</template>

<style scoped>
.toolbar-btn--danger {
  color: var(--adv-danger);
}

.toolbar-btn--danger:hover:not(:disabled) {
  color: var(--adv-danger);
  background: var(--adv-danger-light);
}

:deep(.group-message:hover .msg-actions),
:deep(.group-message .msg-actions:focus-within) {
  opacity: 1;
  pointer-events: auto;
}

/* Participant status bar */
.gc-participants {
  display: flex;
  gap: var(--adv-space-sm, 8px);
  padding: var(--adv-space-sm, 8px) var(--adv-space-md, 16px);
  overflow-x: auto;
  scrollbar-width: none;
  border-bottom: 1px solid var(--adv-border-subtle, rgba(0, 0, 0, 0.06));
  background: var(--adv-surface-card, #fff);
}

.gc-participants::-webkit-scrollbar {
  display: none;
}

:root.dark .gc-participants {
  background: var(--adv-surface-card, #1e1e2e);
  border-bottom-color: rgba(255, 255, 255, 0.06);
}

.gc-participant-chip {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  padding: var(--adv-space-xs, 4px) var(--adv-space-sm, 8px);
  background: var(--adv-surface-elevated, #f8fafc);
  border: none;
  border-radius: var(--adv-radius-md, 8px);
  cursor: pointer;
  flex-shrink: 0;
  transition: background-color 0.2s;
  min-width: 52px;
}

.gc-participant-chip:hover {
  background: var(--adv-surface-hover, #e2e8f0);
}

:root.dark .gc-participant-chip {
  background: var(--adv-surface-elevated, #252536);
}

:root.dark .gc-participant-chip:hover {
  background: rgba(255, 255, 255, 0.1);
}

.gc-chip-avatar {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  object-fit: cover;
}

.gc-chip-initials {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  background: var(--adv-gradient-primary);
  color: #fff;
  font-size: var(--adv-font-body-sm);
  font-weight: 600;
}

.gc-chip-name {
  font-size: var(--adv-font-caption, 11px);
  color: var(--adv-text-secondary);
  max-width: 56px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.gc-chip-mood {
  font-size: var(--adv-font-body-sm);
  line-height: 1;
}

.load-earlier {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: var(--adv-space-sm) 0;
  gap: 4px;
}

.load-earlier-btn {
  background: var(--adv-surface-elevated);
  color: var(--adv-text-secondary);
  border: 1px solid var(--adv-border-light);
  border-radius: var(--adv-radius-lg);
  padding: 6px 16px;
  font-size: var(--adv-font-body-sm);
  cursor: pointer;
  transition: background 0.2s;
}

.load-earlier-btn:hover {
  background: var(--adv-surface-card);
}

.load-earlier-hint {
  font-size: var(--adv-font-caption);
  color: var(--adv-text-tertiary);
}
</style>
