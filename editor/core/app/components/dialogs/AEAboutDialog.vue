<script setup lang="ts">
import { Toast } from '@advjs/gui'

import dayjs from 'dayjs'
import { UAParser } from 'ua-parser-js'
import advjsPkg from '@/../../../packages/advjs/package.json'

import pkg from '@/../package.json'
import { links } from '../../../../../packages/shared/src'

const open = defineModel('open', {
  type: Boolean,
  default: false,
})

const uaResult = UAParser(navigator.userAgent)

const browserName = uaResult.browser.name?.toLowerCase()
const buildTime = dayjs(Number.parseInt(import.meta.env.VITE_APP_BUILD_TIME)).format('YYYY-MM-DD HH:mm:ss')
const latestCommitHash = import.meta.env.VITE_APP_LATEST_COMMIT_HASH

const githubCommitUrl = `${links.github}/commit/${latestCommitHash}`

const source = ref(uaResult.ua)
const { copy, copied } = useClipboard({ source })

async function copyUA() {
  await copy(uaResult.ua)
  if (copied.value) {
    // show toast
    Toast({
      title: 'Success',
      description: 'User-Agent copied to clipboard',
      type: 'success',
    })
    open.value = false
  }
}

/**
 * 拷贝环境信息 for debug
 */
async function copyDebugEnv() {
  const debugEnvTxt = `ADV.JS Editor
Version: ${pkg.version} (advjs@${advjsPkg.version})
Build Time: ${buildTime}
Commit: ${latestCommitHash}

Browser: ${uaResult.browser.name} ${uaResult.browser.version}
Device: ${uaResult.device.vendor} ${uaResult.device.model}${uaResult.device.type ? ` (${uaResult.device.type})` : ''}
Engine: ${uaResult.engine.name} ${uaResult.engine.version}
OS: ${uaResult.os.name} ${uaResult.os.version}${uaResult.cpu.architecture ? ` (${uaResult.cpu.architecture})` : ''}
User-Agent: ${uaResult.ua}`
  await copy(debugEnvTxt)
  if (copied.value) {
    // show toast
    Toast({
      title: 'Success',
      description: 'Debug env info copied to clipboard',
      type: 'success',
    })
    open.value = false
  }
}
</script>

<template>
  <AGUIDialog v-model:open="open" title="About" content-class="w-md">
    <div class="ae-about-dialog p-4 flex flex-col gap-3">
      <header class="ae-about-header">
        <h3 class="ae-about-title">
          ADV.JS Editor
        </h3>
        <div class="ae-about-meta">
          <span>{{ buildTime }}</span>
          <a :href="githubCommitUrl" target="_blank" rel="noopener noreferrer" class="ae-about-link">
            {{ latestCommitHash.substring(0, 7) }}
          </a>
        </div>
      </header>

      <table class="ae-about-table w-full">
        <thead>
          <tr>
            <th scope="col">
              ADV.JS Editor
            </th>
            <th scope="col">
              {{ pkg.version }} (advjs@{{ advjsPkg.version }})
            </th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">
              Browser
            </th>
            <td>
              <span class="inline-flex gap-1 items-center">
                <div v-if="browserName === 'chrome'" class="i-ri-chrome-line" aria-hidden="true" />
                <div v-else-if="browserName === 'firefox'" class="i-ri-firefox-line" aria-hidden="true" />
                <div v-else-if="browserName === 'safari'" class="i-ri-safari-line" aria-hidden="true" />
                <div v-else-if="browserName === 'edge'" class="i-ri-edge-line" aria-hidden="true" />
                {{ uaResult.browser.name }} {{ uaResult.browser.version }}
              </span>
            </td>
          </tr>
          <tr v-if="uaResult.cpu.architecture">
            <th scope="row">
              CPU
            </th>
            <td>
              <span class="inline-flex gap-1 items-center">
                <div class="i-ri-cpu-line" aria-hidden="true" />
                {{ uaResult.cpu.architecture }}
              </span>
            </td>
          </tr>
          <tr>
            <th scope="row">
              Device
            </th>
            <td>
              <span class="inline-flex gap-1 items-center">
                <div class="i-ri-device-line" aria-hidden="true" />
                {{ uaResult.device.vendor }} {{ uaResult.device.model }}
                {{ uaResult.device.type }}
              </span>
            </td>
          </tr>
          <tr>
            <th scope="row">
              Engine
            </th>
            <td>
              <span class="inline-flex gap-1 items-center">
                {{ uaResult.engine.name }} {{ uaResult.engine.version }}
              </span>
            </td>
          </tr>
          <tr>
            <th scope="row">
              OS
            </th>
            <td>
              <span class="inline-flex gap-1 items-center">
                <div class="i-ri-terminal-line" aria-hidden="true" />
                {{ uaResult.os.name }} {{ uaResult.os.version }}
              </span>
            </td>
          </tr>
        </tbody>
      </table>

      <code class="ae-about-ua">
        {{ uaResult.ua }}
      </code>

      <div class="flex gap-2 items-center justify-center">
        <AGUIButton size="mini" @click="copyUA">
          Copy User Agent
        </AGUIButton>
        <AGUIButton size="mini" @click="copyDebugEnv">
          Copy Debug Env
        </AGUIButton>
      </div>
    </div>
  </AGUIDialog>
</template>

<style scoped>
.ae-about-dialog {
  color: var(--agui-c-text-1);
  font-family: var(--agui-font-family-ui);
}

.ae-about-header {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--agui-space-1, 4px);
  text-align: center;
}

.ae-about-title {
  margin: 0;
  font-size: var(--agui-font-size-heading, 14px);
  font-weight: 600;
}

.ae-about-meta {
  display: flex;
  gap: var(--agui-space-2, 8px);
  align-items: center;
  color: var(--agui-c-text-2);
  font-size: var(--agui-font-size-caption, 11px);
}

.ae-about-link {
  color: var(--agui-c-link);
  text-decoration: underline;
}

.ae-about-link:focus-visible {
  outline: var(--agui-focus-width, 2px) solid var(--agui-c-focus);
  outline-offset: 2px;
  border-radius: 2px;
}

.ae-about-table {
  border-collapse: collapse;
  font-size: var(--agui-font-size-body, 12px);
}

.ae-about-table th,
.ae-about-table td {
  padding: 6px 8px;
  border-bottom: 1px solid var(--agui-c-divider-light);
}

.ae-about-table tr > :first-child {
  width: 38%;
  color: var(--agui-c-text-2);
  font-weight: 500;
  text-align: right;
}

.ae-about-table tr > :last-child {
  color: var(--agui-c-text-1);
  font-weight: 500;
  text-align: left;
}

.ae-about-ua {
  padding: 6px 8px;
  border-radius: var(--agui-radius-sm, 5px);
  background: var(--agui-c-bg-soft);
  color: var(--agui-c-text-2);
  font-size: var(--agui-font-size-caption, 11px);
  line-height: 1.45;
  overflow-wrap: anywhere;
  text-align: center;
}
</style>
