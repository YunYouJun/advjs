<script setup lang="ts">
import { TabsContent, TabsList, TabsRoot } from 'reka-ui'
import { computed, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { useAdvContext } from '../../composables/useAdvContext'
import AdvSettingsUtilities from './AdvSettingsUtilities.vue'
import AudioVolume from './settings/AudioVolume.vue'
import DeclaredSettings from './settings/DeclaredSettings.vue'
import DisplaySettings from './settings/DisplaySettings.vue'

const { t, locale } = useI18n()
const { $adv } = useAdvContext()
const sections = computed(() => $adv.gameSettings?.sections(locale.value) ?? [])
const tabs = ['dialogue', 'display', 'audio', 'speech'] as const
const currentTab = shallowRef<(typeof tabs)[number] | 'game'>('dialogue')
</script>

<template>
  <TabsRoot v-model="currentTab" class="adv-settings-panel" :unmount-on-hide="false">
    <header class="adv-settings-header">
      <TabsList class="adv-settings-tab-list" :aria-label="t('settings.title')">
        <AdvMenuPanelTabTitle v-for="tab in tabs" :key="tab" :title="t(`settings.tabs.${tab}`)" :value="tab" />
        <AdvMenuPanelTabTitle v-if="sections.length" :title="t('settings.tabs.game')" value="game" />
      </TabsList>
      <AdvSettingsUtilities />
    </header>
    <div class="adv-settings-tabs">
      <TabsContent v-if="sections.length" class="adv-settings-content" value="game">
        <DeclaredSettings :sections="sections" />
      </TabsContent>
      <TabsContent class="adv-settings-content" value="dialogue">
        <div class="adv-settings-fields">
          <TextPlayPreview />
          <HorizontalDivider />
          <DialogBarSettings />
          <SkipModeSettings />
        </div>
      </TabsContent>
      <TabsContent class="adv-settings-content" value="display">
        <div class="adv-settings-fields">
          <DisplaySettings />
        </div>
      </TabsContent>
      <TabsContent class="adv-settings-content" value="audio">
        <div class="adv-settings-fields">
          <AudioVolume />
        </div>
      </TabsContent>
      <TabsContent class="adv-settings-content" value="speech">
        <div class="adv-settings-fields">
          <SpeechSynthesis />
        </div>
      </TabsContent>
    </div>
    <RightTools />
  </TabsRoot>
</template>

<style lang="scss">
@use '../../styles/settings.scss';
</style>
