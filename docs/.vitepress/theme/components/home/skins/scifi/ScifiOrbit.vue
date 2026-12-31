<script setup lang="ts">
import type { ThreeViewport } from '@advjs/plugin-three'
import { createThreeViewport } from '@advjs/plugin-three'
import { AmbientLight, DirectionalLight, DoubleSide, IcosahedronGeometry, Mesh, MeshBasicMaterial, MeshStandardMaterial, RingGeometry, SphereGeometry, Vector3 } from 'three'
import { onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue'
import { useHomeEnglish } from '../../../../composables/home'
import { usePlayer } from '../../../../composables/player'

const en = useHomeEnglish()
const { variables } = usePlayer()
const canvas = useTemplateRef<HTMLCanvasElement>('canvas')
const unavailable = ref(false)
let view: ThreeViewport | undefined

function reset() {
  if (!view)
    return
  view.camera.position.set(0.2, 1.1, 5.4)
  view.camera.lookAt(0, 0, 0)
  view.controls?.update()
  view.invalidate()
}

onMounted(() => {
  try {
    view = createThreeViewport(canvas.value!, {
      controls: true,
      onContextChange: lost => unavailable.value = lost,
      onError: () => unavailable.value = true,
    })
    if (view.controls) {
      view.controls.enablePan = false
      view.controls.minDistance = 3
      view.controls.maxDistance = 9
    }
    const planet = new Mesh(new IcosahedronGeometry(1.12, 5), new MeshStandardMaterial({ color: 0x268F99, flatShading: true }))
    const ring = new Mesh(new RingGeometry(1.42, 1.75, 96), new MeshBasicMaterial({ color: 0xFCC489, transparent: true, opacity: 0.65, side: DoubleSide }))
    ring.rotation.x = -1.24
    ring.rotation.y = 0.26
    const sun = new DirectionalLight(0xFFEED2, 3.2)
    sun.position.set(-3, 4, 2)
    view.scene.add(planet, ring, sun, new AmbientLight(0x93B8FF, 0.65))
    const lights = new SphereGeometry(0.036, 8, 6)
    const glow = new MeshBasicMaterial({ color: 0xFFDE87 })
    const count = Math.min(80, Number(variables.value.civilizationLevel ?? 1) * 8)
    for (let i = 0; i < count; i++) {
      const light = new Mesh(lights, glow)
      light.position.copy(new Vector3().setFromSphericalCoords(1.12, 0.8 + i * 0.37 % 1.5, i * 2.4))
      view.scene.add(light)
    }
    reset()
  }
  catch {
    unavailable.value = true
  }
})
onBeforeUnmount(() => view?.dispose())
</script>

<template>
  <canvas v-show="!unavailable" ref="canvas" :aria-label="en ? 'Planet OBS-01' : '观测行星 OBS-01'" />
  <p v-if="unavailable">
    {{ en ? 'WebGL unavailable. Continue in the 2D observatory.' : '当前环境无法显示 WebGL，可返回二维观测站继续。' }}
  </p>
  <p v-else>
    {{ en ? 'Drag to orbit. More settlements light up as civilization advances.' : '拖动旋转星球。文明每提升一级，就有更多聚落亮起灯火。' }}
  </p>
  <button v-if="!unavailable" type="button" @click="reset">
    {{ en ? 'Reset view' : '复位镜头' }}
  </button>
</template>

<style scoped>
canvas {
  display: block;
  width: 100%;
  height: min(46svh, 300px);
  border-radius: 10px;
  touch-action: none;
  background: radial-gradient(ellipse at 35% 30%, #193649, #060c16);
}
</style>
