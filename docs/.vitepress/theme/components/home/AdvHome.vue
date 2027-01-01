<script setup lang="ts">
import type { PlayOptions } from '../../composables/hero'
import { provide, ref, useTemplateRef } from 'vue'
import { playKey } from '../../composables/hero'
import { useHomeCopy } from '../../composables/home'
import { provideHomeSkin } from '../../composables/skin'
import HomeCapabilities from './HomeCapabilities.vue'
import HomeCast from './HomeCast.vue'
import HomeEcosystem from './HomeEcosystem.vue'
import HomeFinale from './HomeFinale.vue'
import HomeHero from './HomeHero.vue'
import HomeModular from './HomeModular.vue'
import HomeScriptDemo from './HomeScriptDemo.vue'
import HomeStartStrip from './HomeStartStrip.vue'
import HomeWorkflow from './HomeWorkflow.vue'

const mode = ref<'game' | 'embed'>('game')
const demo = useTemplateRef('demo')
provide(playKey, (options?: PlayOptions) => demo.value?.play(options))
const t = useHomeCopy()
const { skin, ready, phase, duration } = provideHomeSkin()
</script>

<template>
  <div
    class="adv-home"
    :class="{ 'is-ready': ready }"
    :data-locale="t.locale"
    :data-skin="skin"
    :data-phase="phase"
    :style="{ '--skin-phase': `${duration}ms` }"
  >
    <HomeHero />
    <HomeStartStrip @embed="mode = 'embed'" />
    <HomeScriptDemo ref="demo" />
    <HomeWorkflow />
    <HomeModular v-model="mode" />
    <HomeCast />
    <HomeCapabilities />
    <HomeEcosystem />
    <HomeFinale />
  </div>
</template>
