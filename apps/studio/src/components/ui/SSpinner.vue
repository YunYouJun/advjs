<script setup lang="ts">
withDefaults(defineProps<{
  size?: 'sm' | 'md' | 'lg'
  label?: string
}>(), {
  size: 'md',
  label: 'Loading',
})
</script>

<template>
  <span
    class="s-spinner"
    :class="`s-spinner--${size}`"
    role="status"
    :aria-label="label"
  />
</template>

<style scoped>
.s-spinner {
  display: inline-block;
  flex-shrink: 0;
  border-style: solid;
  border-color: currentColor;
  border-right-color: transparent;
  border-radius: 50%;
  animation: s-spinner-rotate 0.7s linear infinite;
}

.s-spinner--sm {
  width: 14px;
  height: 14px;
  border-width: 2px;
}

.s-spinner--md {
  width: 20px;
  height: 20px;
  border-width: 2.25px;
}

.s-spinner--lg {
  width: 28px;
  height: 28px;
  border-width: 2.5px;
}

@keyframes s-spinner-rotate {
  to {
    transform: rotate(360deg);
  }
}

@media (prefers-reduced-motion: reduce) {
  .s-spinner {
    animation-duration: 1.6s;
  }
}
</style>
