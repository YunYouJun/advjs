<script setup lang="ts">
import type { Camera, TransformNode } from '@babylonjs/core'
import type { Quaternion } from '@babylonjs/core/Maths/math.vector'
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector'
import { computed, onBeforeUnmount, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { rotateOnTrackball, trackballPoint } from '../setup/trackball'

const props = defineProps<{ bone: TransformNode, camera: Camera, rotation: Quaternion }>()
const emit = defineEmits<{ rotate: [rotation: Quaternion] }>()
const { t } = useI18n()

function parentToView() {
  const world = props.bone.parent?.computeWorldMatrix(true) ?? Matrix.Identity()
  return world.multiply(props.camera.getViewMatrix())
}
const frame = shallowRef(parentToView())
const observer = props.camera.onViewMatrixChangedObservable.add(() => {
  frame.value = parentToView()
})
onBeforeUnmount(() => props.camera.onViewMatrixChangedObservable.remove(observer))

const axes = computed(() => [Vector3.Right(), Vector3.Up(), Vector3.Forward()].map((axis, i) => {
  const local = axis.rotateByQuaternionToRef(props.rotation, new Vector3())
  const direction = Vector3.TransformNormal(local, frame.value).normalize()
  return { name: 'XYZ'[i], x: 41 * direction.x, y: -41 * direction.y, depth: direction.z }
}).sort((a, b) => b.depth - a.depth))

let drag: { id: number, start: Quaternion, from: Vector3, toParent: Matrix } | undefined
function point(event: PointerEvent) {
  const { left, top, width, height } = (event.currentTarget as HTMLElement).getBoundingClientRect()
  return trackballPoint(2 * (event.clientX - left) / width - 1, 1 - 2 * (event.clientY - top) / height)
}
function begin(event: PointerEvent) {
  if (drag || !event.isPrimary || event.button !== 0)
    return
  const pad = event.currentTarget as HTMLElement
  pad.focus({ preventScroll: true })
  pad.setPointerCapture(event.pointerId)
  drag = { id: event.pointerId, start: props.rotation, from: point(event), toParent: Matrix.Invert(frame.value) }
}
function move(event: PointerEvent) {
  if (drag?.id === event.pointerId)
    emit('rotate', rotateOnTrackball(drag.start, drag.from, point(event), drag.toParent))
}
function finish(event: PointerEvent) {
  if (drag?.id !== event.pointerId)
    return
  if (event.type === 'pointercancel')
    emit('rotate', drag.start)
  drag = undefined
}
function nudge(event: KeyboardEvent) {
  const x = Number(event.key === 'ArrowRight') - Number(event.key === 'ArrowLeft')
  const y = Number(event.key === 'ArrowUp') - Number(event.key === 'ArrowDown')
  if ((!x && !y) || event.ctrlKey || event.metaKey || event.altKey || drag)
    return
  event.preventDefault()
  const step = Math.sin(Math.PI / 180 * (event.shiftKey ? 5 : 1))
  emit('rotate', rotateOnTrackball(props.rotation, trackballPoint(0, 0), trackballPoint(x * step, y * step), Matrix.Invert(frame.value)))
}
</script>

<template>
  <div class="trackball-row">
    <div
      role="group" tabindex="0" class="trackball" :aria-label="t('pose.trackball')" aria-describedby="trackball-help"
      @pointerdown.prevent="begin" @pointermove="move" @pointerup="finish"
      @pointercancel="finish" @lostpointercapture="finish" @keydown="nudge"
    >
      <svg viewBox="-56 -56 112 112" aria-hidden="true">
        <g fill="none" stroke="var(--agui-c-control-border)" stroke-width="0.9">
          <circle r="54" />
          <ellipse rx="22" ry="54" opacity=".38" />
          <ellipse rx="54" ry="22" opacity=".38" />
        </g>
        <g v-for="axis in axes" :key="axis.name" :class="`axis-${axis.name}`">
          <line :x1="-axis.x" :y1="-axis.y" :x2="axis.x" :y2="axis.y" stroke="currentColor" stroke-dasharray="2 3" />
          <line :x2="axis.x" :y2="axis.y" stroke="currentColor" stroke-width="1.8" />
          <circle :cx="axis.x" :cy="axis.y" r="9" fill="currentColor" />
          <text :x="axis.x" :y="axis.y + 3.5" text-anchor="middle" fill="var(--agui-c-bg-panel)">{{ axis.name }}</text>
        </g>
      </svg>
    </div>
    <div>
      <strong>{{ t('pose.trackball') }}</strong>
      <p id="trackball-help">
        {{ t('pose.drag') }}
      </p>
    </div>
  </div>
</template>

<style scoped>
.trackball-row {
  display: flex;
  gap: var(--agui-space-3);
  align-items: center;
  flex-wrap: wrap;
}
.trackball-row > div:last-child {
  flex: 1 1 80px;
  overflow-wrap: anywhere;
}
.trackball {
  flex: 0 1 108px;
  border-radius: 50%;
  touch-action: none;
  user-select: none;
  cursor: grab;
  background: var(--agui-c-bg-soft);
}
.trackball:focus-visible {
  outline: 2px solid var(--agui-c-focus);
  outline-offset: 2px;
}
.trackball:active {
  background: var(--agui-c-selection);
  cursor: grabbing;
}
svg {
  width: 100%;
  display: block;
  font-size: 11px;
  font-weight: 600;
  pointer-events: none;
}
.axis-X {
  color: var(--agui-c-danger-text);
}
.axis-Y {
  color: var(--agui-c-success-text);
}
.axis-Z {
  color: var(--agui-c-link);
}
p {
  margin: var(--agui-space-1) 0 0;
  color: var(--agui-c-text-2);
  font-size: var(--agui-font-size-caption);
}
</style>
