<script setup lang="ts">
import { useId } from 'vue'

const gradientId = `advjs-mark-${useId()}`
</script>

<template>
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 24 24"
    role="img"
    aria-label="ADV.JS"
  >
    <defs>
      <linearGradient :id="gradientId" x1="4" y1="4" x2="18" y2="21" gradientUnits="userSpaceOnUse">
        <stop stop-color="#22ffe9" />
        <stop offset="1" stop-color="#2595e9" />
      </linearGradient>
    </defs>
    <path
      :fill="`url(#${gradientId})`"
      d="M14 10.25 17 8v6l-3-2.25V14H7V8h7v2.25ZM5.763 17H20V5H4v13.385L5.763 17Zm.692 2L2 22.5V4a1 1 0 0 1 1-1h18a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H6.455Z"
    />
  </svg>
</template>
