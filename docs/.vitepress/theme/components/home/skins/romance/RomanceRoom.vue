<script setup lang="ts">
withDefaults(defineProps<{ cast?: boolean }>(), { cast: true })
</script>

<template>
  <div class="library" aria-hidden="true">
    <img v-if="cast" class="lin" src="https://yunlefun-assets-prod-1325586649.cos.ap-shanghai.myqcloud.com/games/advjs-home/v1/romance/lin-xia.571d52855bec.webp" alt="">
  </div>
</template>

<style scoped>
.library {
  background: url('https://yunlefun-assets-prod-1325586649.cos.ap-shanghai.myqcloud.com/games/advjs-home/v1/romance/library.c0b80356f635.webp')
    32% center / cover;
}

.lin {
  position: absolute;
  width: 53%;
  height: calc(100% - 50px);
  right: 0;
  bottom: 0;
  object-fit: contain;
  object-position: bottom;
  transition:
    left 0.36s var(--h-ease),
    right 0.36s var(--h-ease),
    bottom 0.36s var(--h-ease),
    width 0.36s var(--h-ease),
    height 0.36s var(--h-ease),
    transform 0.36s var(--h-ease);
}

@media (prefers-reduced-motion: reduce) {
  .lin {
    transition: none;
  }
}
</style>
