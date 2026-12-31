<script setup lang="ts">
import { ref } from 'vue'
import { useHomeEnglish } from '../../../../composables/home'
import BookArt from './BookArt.vue'
import { plates, summerGallery } from './gallery'

const en = useHomeEnglish()
const gallery = summerGallery()
const selected = ref(gallery.unlocked.value[0])
</script>

<template>
  <p>{{ en ? 'Collect both endings to fill the album.' : '瓜子和敲门声，各藏着一幅结局插画。' }} {{ gallery.unlocked.value.length }}/2</p>
  <BookArt v-if="selected" :scene="selected" />
  <div class="actions">
    <button
      v-for="plate in plates" :key="plate.id" type="button"
      :disabled="!gallery.isUnlocked(plate.id)" :aria-pressed="selected === plate.id"
      @click="selected = plate.id"
    >
      {{ gallery.isUnlocked(plate.id) ? '✓' : '○' }} {{ en ? plate.en : plate.title }}
    </button>
  </div>
</template>
