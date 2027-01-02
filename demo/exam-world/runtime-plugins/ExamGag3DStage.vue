<script setup lang="ts">
import type { ThreeSceneSetup, ThreeViewport } from '@advjs/plugin-three'
import AdvThreeCanvas from '@advjs/plugin-three/client/AdvThreeCanvas.vue'
import {
  AmbientLight,
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  DirectionalLight,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshStandardMaterial,
  TorusGeometry,
} from 'three'
import { computed } from 'vue'

const props = defineProps<{
  dodgeCount: number
  isSecondRun: boolean
}>()

const reducedMotion = computed(() =>
  typeof window !== 'undefined'
  && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
)

function createFaceTexture(text: string, bg: string, fg: string) {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 256
  const ctx = canvas.getContext('2d')
  if (ctx) {
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, 256, 256)
    ctx.strokeStyle = fg
    ctx.lineWidth = 14
    ctx.strokeRect(18, 18, 220, 220)
    ctx.fillStyle = fg
    ctx.font = 'bold 76px "Songti SC", serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(text, 128, 132)
  }
  return new CanvasTexture(canvas)
}

function createGlassesGroup() {
  const glasses = new Group()
  const frameMat = new MeshStandardMaterial({ color: '#1e2430', roughness: 0.35, metalness: 0.25 })
  const lensMat = new MeshStandardMaterial({ color: '#e0f2fe', roughness: 0.1, metalness: 0.4, transparent: true, opacity: 0.72 })

  const leftRim = new Mesh(new TorusGeometry(0.46, 0.08, 12, 24), frameMat)
  leftRim.position.x = -0.62
  const rightRim = new Mesh(new TorusGeometry(0.46, 0.08, 12, 24), frameMat)
  rightRim.position.x = 0.62
  const bridge = new Mesh(new BoxGeometry(0.36, 0.1, 0.1), frameMat)

  const leftLens = new Mesh(new BoxGeometry(0.76, 0.62, 0.04), lensMat)
  leftLens.position.x = -0.62
  const rightLens = new Mesh(new BoxGeometry(0.76, 0.62, 0.04), lensMat)
  rightLens.position.x = 0.62

  glasses.add(leftRim, rightRim, bridge, leftLens, rightLens)
  glasses.position.set(1.85, 0.35, 0.4)
  glasses.scale.setScalar(0.58)
  return glasses
}

function createPaperPlane() {
  const geometry = new BufferGeometry()
  const vertices = new Float32Array([
    0.75,
    0,
    0,
    -0.55,
    0.05,
    0.42,
    -0.55,
    0.05,
    -0.42,
    0.75,
    0,
    0,
    -0.55,
    -0.22,
    0,
    -0.55,
    0.05,
    0.42,
    0.75,
    0,
    0,
    -0.55,
    0.05,
    -0.42,
    -0.55,
    -0.22,
    0,
  ])
  geometry.setAttribute('position', new Float32BufferAttribute(vertices, 3))
  geometry.computeVertexNormals()
  const material = new MeshStandardMaterial({ color: '#fffdf7', roughness: 0.75, side: DoubleSide })
  const plane = new Mesh(geometry, material)
  plane.scale.setScalar(0.72)
  return plane
}

let stampGroup: Group | undefined
let orbitGroup: Group | undefined
let elapsed = 0

const setup: ThreeSceneSetup = ({ scene, camera }) => {
  camera.position.set(0, 0.6, 4.8)
  camera.lookAt(0, 0, 0)

  scene.add(new AmbientLight('#fffdf7', 1.2))
  const keyLight = new DirectionalLight('#ffffff', 1.35)
  keyLight.position.set(3, 5, 4)
  scene.add(keyLight)

  stampGroup = new Group()
  const faces = [
    createFaceTexture('0分', '#b91c1c', '#fffdf7'),
    createFaceTexture('审题!', '#fffdf7', '#b91c1c'),
    createFaceTexture('解：', '#1d4ed8', '#fffdf7'),
    createFaceTexture('甲卷', '#faf6ec', '#1e2430'),
    createFaceTexture('×', '#b91c1c', '#fef08a'),
    createFaceTexture('ADV', '#0f172a', '#22ffe9'),
  ]
  const cubeMaterials = faces.map(map => new MeshStandardMaterial({ map, roughness: 0.45 }))
  const stampCube = new Mesh(new BoxGeometry(1.55, 1.55, 1.55), cubeMaterials)
  stampGroup.add(stampCube)
  stampGroup.rotation.set(0.32, 0.56, -0.1)
  scene.add(stampGroup)

  orbitGroup = new Group()
  const glasses = createGlassesGroup()
  const plane = createPaperPlane()
  plane.position.set(-1.95, 0.5, -0.25)
  plane.rotation.set(0.15, 0.5, 0.2)
  orbitGroup.add(glasses, plane)
  scene.add(orbitGroup)

  return () => {
    stampGroup = undefined
    orbitGroup = undefined
  }
}

function handleFrame(_viewport: ThreeViewport, deltaSeconds: number) {
  if (!stampGroup || !orbitGroup)
    return
  const speedBoost = 1 + props.dodgeCount * 1.15 + (props.isSecondRun ? 0.55 : 0)
  elapsed += deltaSeconds * speedBoost
  stampGroup.rotation.y += deltaSeconds * 0.9 * speedBoost
  stampGroup.rotation.x = Math.sin(elapsed * 1.3) * (0.28 + Math.min(0.45, props.dodgeCount * 0.1))
  stampGroup.position.y = Math.sin(elapsed * 2.1) * 0.08
  orbitGroup.rotation.y -= deltaSeconds * 0.72 * speedBoost
}
</script>

<template>
  <div class="gag-3d-shell" :class="{ 'is-frenzied': dodgeCount > 0 }">
    <AdvThreeCanvas
      label="3D 鬼畜零分印章舞台"
      :setup="setup"
      :continuous="!reducedMotion"
      :on-frame="handleFrame"
    >
      <template #error>
        <div class="gag-3d-fallback" role="img" aria-label="3D 零分印章降级视图">
          <span class="fallback-stamp">× 0分</span>
          <small>WebGL 不可用，已切换试卷印章模式</small>
        </div>
      </template>
    </AdvThreeCanvas>
    <span class="gag-3d-caption">
      {{ dodgeCount > 0 ? `3D 印章暴走中 · ×${dodgeCount + 1}` : (isSecondRun ? '二周目 3D 防作弊扫描' : 'Three.js 轻量 3D 彩蛋') }}
    </span>
  </div>
</template>

<style scoped>
.gag-3d-shell {
  position: relative;
  width: 100%;
  height: 152px;
  margin-bottom: 0.85rem;
  border: 1.5px solid #1e2430;
  border-radius: 4px;
  background: radial-gradient(circle at 50% 45%, rgb(254 226 226 / 85%), transparent 68%), #faf6ec;
  overflow: hidden;
}

.gag-3d-shell.is-frenzied {
  border-color: #b91c1c;
  background: radial-gradient(circle at 50% 45%, rgb(254 202 202 / 92%), transparent 72%), #fef2f2;
}

.gag-3d-caption {
  position: absolute;
  right: 0.5rem;
  bottom: 0.4rem;
  padding: 0.1rem 0.45rem;
  border-radius: 3px;
  background: rgb(30 36 48 / 82%);
  color: #faf6ec;
  font-family: monospace;
  font-size: 0.72rem;
  font-weight: 700;
  pointer-events: none;
}

.gag-3d-fallback {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.35rem;
  height: 100%;
  color: #b91c1c;
}

.fallback-stamp {
  padding: 0.25rem 0.85rem;
  border: 3px solid currentColor;
  border-radius: 4px;
  font-size: 1.35rem;
  font-weight: 800;
  transform: rotate(-8deg);
}

.gag-3d-fallback small {
  color: #475569;
  font-size: 0.78rem;
}
</style>
