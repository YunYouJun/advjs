<script lang="ts" setup>
import type { CameraInfo, HumanBonesType } from '@advjs/plugin-babylon'
import type { VrmStage } from '../setup'
import AGUICheckbox from '@advjs/gui/components/AGUICheckbox.vue'
import AGUIDetails from '@advjs/gui/components/AGUIDetails.vue'
import AGUIProperty from '@advjs/gui/components/AGUIProperty.vue'
import AGUISlider from '@advjs/gui/components/AGUISlider.vue'
import AGUIButton from '@advjs/gui/components/button/AGUIButton.vue'
import AGUISelect from '@advjs/gui/components/select/AGUISelect.vue'
import { captureCameraInfo, HumanBones } from '@advjs/plugin-babylon'
import { Quaternion, Tools } from '@babylonjs/core'
import { useEventListener } from '@vueuse/core'
import { computed, onBeforeUnmount, reactive, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import BoneTrackball from './BoneTrackball.vue'

const props = defineProps<{ stage: VrmStage }>()
const { t } = useI18n()
const { manager, gizmos } = props.stage
const bones = HumanBones.flatMap((name) => {
  const node = manager.humanoidBone[name]
  return node?.rotationQuaternion
    ? [{
        name,
        node,
        initial: node.rotationQuaternion.clone(),
        position: node.position.clone(),
      }]
    : []
})
const options = computed(() => bones.map(({ name }) => ({ value: name, label: t(`bones.${name}`) })))
const selected = ref<HumanBonesType>(bones.find(bone => bone.name === 'head')?.name ?? bones[0]?.name)
const current = computed(() => bones.find(bone => bone.name === selected.value))
const rotation = shallowRef(Quaternion.Identity())
const axes = ['x', 'y', 'z'] as const
const degrees = reactive({ x: 0, y: 0, z: 0 })
const camera = ref<CameraInfo>()
const expressions = reactive(Object.fromEntries(manager.getMorphingList().map(name => [name, 0])))
const showRings = ref(gizmos.rotationGizmoEnabled)
const showMove = ref(gizmos.positionGizmoEnabled)

watch(showRings, (enabled) => {
  gizmos.rotationGizmoEnabled = enabled
})
watch(showMove, (enabled) => {
  gizmos.positionGizmoEnabled = enabled
})
useEventListener(document, 'keydown', (event) => {
  if (event.repeat || event.ctrlKey || event.altKey || event.metaKey || event.isComposing)
    return
  if (event.target instanceof HTMLElement && event.target.closest('input, select, textarea, [contenteditable], [role="combobox"], [role="listbox"]'))
    return
  if (event.key === 'w')
    showMove.value = !showMove.value
  if (event.key === 'e')
    showRings.value = !showRings.value
})

function readPose() {
  const pose = current.value?.node.rotationQuaternion
  if (!pose)
    return
  rotation.value = pose.clone()
  const angles = pose.toEulerAngles()
  for (const axis of axes)
    degrees[axis] = Number(Tools.ToDegrees(angles[axis]).toFixed(2))
}

function rotate(axis: typeof axes[number], value: number) {
  if (!current.value)
    return
  degrees[axis] = value
  const { x, y, z } = degrees
  rotation.value = Quaternion.FromEulerAngles(
    Tools.ToRadians(x),
    Tools.ToRadians(y),
    Tools.ToRadians(z),
  )
  current.value.node.rotationQuaternion = rotation.value.clone()
}

function applyPose(pose: Quaternion) {
  if (!current.value)
    return
  current.value.node.rotationQuaternion = pose.clone()
  readPose()
}

function resetBone() {
  const bone = current.value
  if (bone) {
    bone.node.position.copyFrom(bone.position)
    applyPose(bone.initial)
  }
}

watch(current, (bone) => {
  gizmos.attachToNode(bone?.node ?? null)
  readPose()
}, { immediate: true })

// A rotation about a local axis can change all three displayed Euler angles.
const rings = gizmos.gizmos.rotationGizmo!
const drags = [rings.xGizmo, rings.yGizmo, rings.zGizmo].map(gizmo => gizmo.dragBehavior.onDragObservable)
for (const drag of drags)
  drag.add(readPose)
onBeforeUnmount(() => {
  for (const drag of drags)
    drag.removeCallback(readPose)
})

function morph(name: string, value: number) {
  expressions[name] = value
  manager.morphing(name, value)
}
</script>

<template>
  <aside class="inspector">
    <AGUIDetails :title="t('pose.bones')" open>
      <AGUISelect v-model="selected" :label="t('pose.bones')" :options="options" />
      <template v-if="current">
        <BoneTrackball :key="selected" :camera="stage.camera" :bone="current.node" :rotation="rotation" @rotate="applyPose" />
        <AGUIProperty v-for="axis of axes" :key="axis" :label="`${axis.toUpperCase()} (°)`" :for="`bone-${axis}`">
          <AGUISlider
            :id="`bone-${axis}`" :label="`${t('pose.rotation')} ${axis.toUpperCase()}`" show-input
            :min="-180" :max="180" :step="0.1" :model-value="degrees[axis]"
            @update:model-value="rotate(axis, $event)"
          />
        </AGUIProperty>
        <AGUIButton @click="resetBone">
          {{ t('pose.reset') }}
        </AGUIButton>
        <div class="handles">
          <AGUICheckbox v-model:checked="showRings" :label="t('pose.rings')" />
          <AGUICheckbox v-model:checked="showMove" :label="t('pose.move')" />
        </div>
      </template>
    </AGUIDetails>
    <AGUIDetails v-if="Object.keys(expressions).length" :title="t('pose.expression')">
      <AGUIProperty v-for="(value, name, index) in expressions" :key="name" :label="name" :for="`morph-${index}`">
        <AGUISlider
          :id="`morph-${index}`" :label="name" :model-value="value" :max="1" :step="0.01" show-input
          @update:model-value="morph(name, $event)"
        />
      </AGUIProperty>
    </AGUIDetails>
    <AGUIDetails :title="t('pose.camera')">
      <AGUIButton @click="camera = captureCameraInfo(stage.camera)">
        {{ t('pose.capture') }}
      </AGUIButton>
      <pre v-if="camera">{{ JSON.stringify(camera, null, 2) }}</pre>
    </AGUIDetails>
    <a href="https://github.com/YunYouJun/advjs" target="_blank" rel="noopener noreferrer">ADV.JS · GitHub</a>
  </aside>
</template>

<style scoped>
.inspector {
  min-width: 0;
  overflow: auto;
  background: var(--agui-c-bg-panel);
  border-inline-start: 1px solid var(--agui-c-divider);
}
.inspector a {
  display: block;
  padding: var(--agui-space-3);
  color: var(--agui-c-link);
}
.handles {
  display: flex;
  flex-wrap: wrap;
  gap: var(--agui-space-3);
}
pre {
  margin: 0;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
</style>
