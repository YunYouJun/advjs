<script setup lang="ts">
import type { CollabRole } from '../../stores/useCollabStore'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import LayoutPage from '../../components/common/LayoutPage.vue'
import { studioIcons } from '../../components/ui/icons'
import SBadge from '../../components/ui/SBadge.vue'
import SButton from '../../components/ui/SButton.vue'
import SFormField from '../../components/ui/SFormField.vue'
import SIcon from '../../components/ui/SIcon.vue'
import SInput from '../../components/ui/SInput.vue'
import SList from '../../components/ui/SList.vue'
import SSelect from '../../components/ui/SSelect.vue'
import SSwipeActions from '../../components/ui/SSwipeActions.vue'
import { useCloudbaseApp } from '../../composables/useCloudbase'
import { useCollabStore } from '../../stores/useCollabStore'

const { t } = useI18n()
const collabStore = useCollabStore()

let cloudApp: ReturnType<typeof useCloudbaseApp> | null = null
try {
  cloudApp = useCloudbaseApp()
}
catch {
  // CloudBase not available
}

// Invite form state
const inviteUid = ref('')
const inviteDisplayName = ref('')
const inviteRole = ref<CollabRole>('editor')
const isInviting = ref(false)
const inviteError = ref('')

const room = computed(() => collabStore.currentRoom)
const members = computed(() => room.value?.members ?? [])
const onlineUids = computed(() =>
  new Set(collabStore.onlineUsers.filter(u => u.online).map(u => u.uid)),
)

const editableRoleOptions = computed(() => [
  { value: 'editor', label: t('collabSettings.roleEditor') },
  { value: 'viewer', label: t('collabSettings.roleViewer') },
])

const roleLabelMap: Record<CollabRole, string> = {
  owner: 'collabSettings.roleOwner',
  editor: 'collabSettings.roleEditor',
  viewer: 'collabSettings.roleViewer',
}

const roleBadgeVariantMap: Record<CollabRole, 'gold' | 'primary' | 'neutral'> = {
  owner: 'gold',
  editor: 'primary',
  viewer: 'neutral',
}

async function handleInvite() {
  if (!cloudApp || !inviteUid.value.trim()) {
    inviteError.value = t('collabSettings.inviteUidRequired')
    return
  }

  isInviting.value = true
  inviteError.value = ''

  const ok = await collabStore.inviteMember(
    cloudApp,
    inviteUid.value.trim(),
    inviteDisplayName.value.trim() || inviteUid.value.trim(),
    inviteRole.value,
  )

  if (ok) {
    inviteUid.value = ''
    inviteDisplayName.value = ''
    inviteRole.value = 'editor'
  }
  else {
    inviteError.value = collabStore.error || t('collabSettings.inviteFailed')
  }
  isInviting.value = false
}

async function handleRemove(uid: string) {
  if (!cloudApp)
    return
  await collabStore.removeMember(cloudApp, uid)
}

async function handleRoleChange(uid: string, newRole: CollabRole) {
  if (!cloudApp)
    return
  await collabStore.updateMemberRole(cloudApp, uid, newRole)
}
</script>

<template>
  <LayoutPage
    :title="t('collabSettings.title')"
    show-back-button
    default-href="/tabs/workspace"
  >
    <div class="page-container">
      <!-- No Room -->
      <div v-if="!room" class="section-card">
        <p class="empty-hint">
          {{ t('collabSettings.noRoom') }}
        </p>
      </div>

      <!-- Room Info -->
      <template v-else>
        <!-- Members List -->
        <div class="section-card">
          <h3 class="section-card__title">
            <SIcon :icon="studioIcons.shieldCheckmark" />
            {{ t('collabSettings.membersTitle', { count: members.length }) }}
          </h3>

          <SList class="members-list" lines="none">
            <SSwipeActions
              v-for="member in members"
              :key="member.uid"
              :disabled="!(collabStore.isOwner && member.role !== 'owner')"
            >
              <div class="member-item" role="listitem">
                <!-- Avatar placeholder -->
                <div class="member-avatar" :class="{ 'member-avatar--online': onlineUids.has(member.uid) }">
                  {{ (member.displayName || member.uid).charAt(0).toUpperCase() }}
                </div>
                <div class="member-info">
                  <h4 class="member-name">
                    {{ member.displayName || member.uid }}
                  </h4>
                  <p class="member-uid">
                    {{ member.uid }}
                  </p>
                </div>
                <!-- Role badge / selector -->
                <div class="member-role-area">
                  <span v-if="onlineUids.has(member.uid)" class="online-dot" />
                  <SBadge
                    v-if="member.role === 'owner'"
                    :variant="roleBadgeVariantMap[member.role]"
                  >
                    {{ t(roleLabelMap[member.role]) }}
                  </SBadge>
                  <SSelect
                    v-else-if="collabStore.isOwner"
                    size="sm"
                    :model-value="member.role"
                    :options="editableRoleOptions"
                    @update:model-value="(val: string) => handleRoleChange(member.uid, val as CollabRole)"
                  />
                  <SBadge v-else :variant="roleBadgeVariantMap[member.role]">
                    {{ t(roleLabelMap[member.role]) }}
                  </SBadge>
                </div>
              </div>

              <!-- Slide to remove (owner only, can't remove self) -->
              <template v-if="collabStore.isOwner && member.role !== 'owner'" #actions="{ close }">
                <button
                  type="button"
                  class="swipe-remove-btn"
                  @click="close(); handleRemove(member.uid)"
                >
                  <SIcon :icon="studioIcons.personRemove" />
                  <span>{{ t('collabSettings.remove') }}</span>
                </button>
              </template>
            </SSwipeActions>
          </SList>
        </div>

        <!-- Invite Form (owner only) -->
        <div v-if="collabStore.isOwner" class="section-card">
          <h3 class="section-card__title">
            <SIcon :icon="studioIcons.personAdd" />
            {{ t('collabSettings.inviteTitle') }}
          </h3>

          <div class="invite-form">
            <SFormField :label="t('collabSettings.uidLabel')">
              <SInput
                v-model="inviteUid"
                class="invite-field-control"
                :placeholder="t('collabSettings.uidPlaceholder')"
              />
            </SFormField>
            <SFormField :label="t('collabSettings.nameLabel')">
              <SInput
                v-model="inviteDisplayName"
                class="invite-field-control"
                :placeholder="t('collabSettings.namePlaceholder')"
              />
            </SFormField>
            <SFormField :label="t('collabSettings.roleLabel')">
              <SSelect
                class="invite-field-control"
                :model-value="inviteRole"
                :options="editableRoleOptions"
                @update:model-value="(val: string) => inviteRole = val as CollabRole"
              />
            </SFormField>

            <p v-if="inviteError" class="invite-error" role="alert">
              {{ inviteError }}
            </p>

            <SButton
              block
              :disabled="isInviting || !inviteUid.trim()"
              :loading="isInviting"
              @click="handleInvite"
            >
              <SIcon :icon="studioIcons.personAdd" />
              {{ isInviting ? t('collabSettings.inviting') : t('collabSettings.invite') }}
            </SButton>
          </div>
        </div>
      </template>
    </div>
  </LayoutPage>
</template>

<style scoped>
.page-container {
  padding: var(--adv-space-md);
  display: flex;
  flex-direction: column;
  gap: var(--adv-space-md);
  max-width: 560px;
  margin: 0 auto;
}

.section-card {
  padding: var(--adv-space-lg);
  border-radius: var(--adv-radius-lg);
  background: var(--adv-surface-card);
  border: 1px solid var(--adv-border-subtle);
  box-shadow: var(--adv-shadow-subtle);
  display: flex;
  flex-direction: column;
  gap: var(--adv-space-md);
}

.section-card__title {
  font-size: var(--adv-font-body);
  font-weight: 600;
  color: var(--adv-text-primary);
  margin: 0;
  display: flex;
  align-items: center;
  gap: var(--adv-space-xs);
}

.empty-hint {
  text-align: center;
  color: var(--adv-text-tertiary);
  padding: var(--adv-space-xl) 0;
  margin: 0;
}

/* ── Members List ── */
.members-list {
  background: transparent;
  padding: 0;
  gap: var(--adv-space-xs);
}

.member-item {
  display: flex;
  align-items: center;
  gap: var(--adv-space-sm);
  padding: 8px 0;
}

.member-info {
  flex: 1;
  min-width: 0;
}

.member-name {
  margin: 0;
  font-size: var(--adv-font-body);
  font-weight: 600;
  color: var(--adv-text-primary);
}

.member-avatar {
  width: 36px;
  height: 36px;
  border-radius: 50%;
  background: var(--adv-surface-elevated);
  color: var(--adv-text-secondary);
  font-weight: 600;
  font-size: var(--adv-font-body-sm);
  display: flex;
  align-items: center;
  justify-content: center;
  position: relative;
  flex-shrink: 0;
}

.member-avatar--online {
  box-shadow: 0 0 0 2px var(--adv-success);
}

.member-uid {
  margin: 2px 0 0;
  font-size: var(--adv-font-body-sm);
  color: var(--adv-text-tertiary);
}

.member-role-area {
  display: flex;
  align-items: center;
  gap: 6px;
}

.online-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--adv-success);
  flex-shrink: 0;
}

.swipe-remove-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 0 12px;
  border: none;
  border-radius: var(--adv-radius-sm);
  background: var(--adv-danger);
  color: #ffffff;
  font-size: var(--adv-font-body-sm);
  font-weight: 600;
  cursor: pointer;
}

/* ── Invite Form ── */
.invite-form {
  display: flex;
  flex-direction: column;
  gap: var(--adv-space-sm);
}

.invite-field-control {
  flex: 1;
  width: 100%;
}

.invite-error {
  margin: 0;
  font-size: var(--adv-font-body-sm);
  color: var(--adv-danger);
}
</style>
