<script setup lang="ts">
import type { GitHubRepo } from '../../stores/useGitHubStore'
import { Toast } from '@advjs/gui'

const open = defineModel('open', {
  type: Boolean,
  default: false,
})

const dialogStore = useDialogStore()
const githubStore = useGitHubStore()

const ownerOptions = computed(() => {
  const options = [
    {
      icon: 'i-ri-user-line',
      label: githubStore.user!.login,
      value: githubStore.user!.login,
    },
  ]
  return [...options, ...githubStore.orgs.map(org => ({
    icon: 'i-ri-building-line',
    label: org.login!,
    value: org.login!,
  }))]
})

onMounted(async () => {
  await githubStore.getOrgs()
  await githubStore.getOwnerRepos()
})

const loading = ref(false)
async function connectRepo(repo: GitHubRepo) {
  loading.value = true
  await githubStore.connectRepo(repo)
  loading.value = false

  dialogStore.openStates.githubRepos = false
  Toast({
    title: 'Connected to GitHub Repo',
    description: `${repo.owner.login}/${repo.name}`,
    type: 'success',
  })
}

function openRepoUrl(repo: GitHubRepo) {
  window.open(repo.html_url, '_blank')
}
</script>

<template>
  <AGUIDialog v-model:open="open" title="Connect GitHub Repos" content-class="w-md h-md">
    <AGUILoading v-model:show="loading" class="absolute z-99" />
    <div class="p-1 flex flex-col gap-1 size-full">
      <div class="actions flex gap-1 items-center justify-end">
        <AGUISelect
          :options="ownerOptions"
          class="w-1/2"
          placeholder="Select Owner"
          :model-value="githubStore.selectedOwner?.login"
          :multiple="false"
          @update:model-value="async (value) => {
            loading = true
            if (value === githubStore.user?.login) {
              githubStore.selectedOwner = githubStore.user
            }
            else {
              githubStore.selectedOwner = githubStore.orgs.find((org) => org.login === value)!
            }
            await githubStore.getOwnerRepos()
            loading = false
          }"
        />

        <AGUIInput v-model="githubStore.searchKeywords" />

        <AGUIButton
          class="whitespace-nowrap"
          @click="async () => {
            loading = true
            await githubStore.getOwnerRepos()
            loading = false
          }"
        >
          Refresh Repos
        </AGUIButton>
      </div>

      <ul class="m-0 p-0 list-none flex flex-col gap-1 overflow-auto">
        <li
          v-for="repo in githubStore.filteredRepos"
          :key="repo.id"
          class="ae-github-repo-item flex gap-2 items-center justify-between"
        >
          <div class="flex flex-1 gap-2 min-w-0 items-center">
            <img :src="repo.owner.avatar_url" alt="" class="rounded-full shrink-0 size-8">
            <div class="flex flex-col min-w-0">
              <h3 class="ae-github-repo-title font-semibold m-0 truncate">
                {{ repo.owner.login }}/{{ repo.name }}
              </h3>
              <p v-if="repo.description" class="ae-github-repo-desc m-0 truncate">
                {{ repo.description }}
              </p>
            </div>
          </div>

          <div class="flex shrink-0 gap-1 items-center">
            <AGUIIconButton
              title="Open repository on GitHub"
              icon="i-ri-external-link-line"
              @click="openRepoUrl(repo)"
            />
            <AGUIButton v-if="githubStore.connectedRepo?.id !== repo.id" size="mini" @click="connectRepo(repo)">
              Connect
            </AGUIButton>
            <AGUIButton v-else size="mini" variant="outline" @click="githubStore.disconnectRepo()">
              Disconnect
            </AGUIButton>
          </div>
        </li>
      </ul>
    </div>
  </AGUIDialog>
</template>

<style scoped>
.ae-github-repo-item {
  padding: 6px 8px;
  border: 1px solid var(--agui-c-divider-light);
  border-radius: var(--agui-radius-sm, 5px);
  background: var(--agui-c-bg-soft);
  transition: background-color var(--agui-motion-duration, 120ms) var(--agui-motion-ease, ease);
}

.ae-github-repo-item:hover {
  background: var(--agui-c-item-hover);
}

.ae-github-repo-title {
  color: var(--agui-c-text-1);
  font-size: var(--agui-font-size-body, 12px);
  line-height: 1.4;
}

.ae-github-repo-desc {
  color: var(--agui-c-text-2);
  font-size: var(--agui-font-size-caption, 11px);
  line-height: 1.4;
}

@media (prefers-reduced-motion: reduce) {
  .ae-github-repo-item {
    transition: none;
  }
}
</style>
