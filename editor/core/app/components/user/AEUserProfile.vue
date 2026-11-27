<script setup lang="ts">
import dayjs from 'dayjs'

const { loggedIn, user, session, clear } = useUserSession()
</script>

<template>
  <div v-if="loggedIn" class="ae-user-profile flex flex-col gap-2 items-center justify-center">
    <div class="ae-user-avatar rounded-full size-18 overflow-hidden">
      <img v-if="user?.github?.avatar_url" :src="user?.github.avatar_url" alt="User Avatar" class="rounded-full size-full">
      <div v-else class="ae-user-avatar-placeholder rounded-full size-full" />
    </div>

    <div class="ae-user-meta flex flex-col gap-1 items-center justify-center">
      <div class="ae-user-name font-semibold">
        {{ user?.github?.name }}
      </div>
      <a
        :href="user?.github?.html_url"
        target="_blank"
        rel="noopener noreferrer"
        class="ae-user-link flex gap-1 items-center hover:underline"
        :github-id="user?.github?.id"
      >
        <div i-ri-github-line aria-hidden="true" /> {{ user?.github?.login }}
      </a>
      <div class="ae-user-sub">
        {{ user?.github?.email }}
      </div>

      <p class="ae-user-since m-0">
        Logged in since {{ dayjs(session?.loggedInAt as Date).format('YYYY-MM-DD HH:mm:ss') }}
      </p>
    </div>

    <AGUIButton size="mini" @click="clear">
      Sign Out
    </AGUIButton>
  </div>
</template>

<style scoped>
.ae-user-profile {
  color: var(--agui-c-text-1);
  font-family: var(--agui-font-family-ui);
}

.ae-user-avatar {
  border: 1px solid var(--agui-c-border);
}

.ae-user-avatar-placeholder {
  background: var(--agui-c-bg-soft);
}

.ae-user-meta {
  font-size: var(--agui-font-size-body, 12px);
}

.ae-user-name {
  color: var(--agui-c-text-1);
}

.ae-user-link {
  color: var(--agui-c-link);
}

.ae-user-link:focus-visible {
  outline: var(--agui-focus-width, 2px) solid var(--agui-c-focus);
  outline-offset: 2px;
  border-radius: 2px;
}

.ae-user-sub,
.ae-user-since {
  color: var(--agui-c-text-2);
  font-size: var(--agui-font-size-caption, 11px);
}
</style>
