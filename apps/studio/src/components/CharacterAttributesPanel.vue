<script setup lang="ts">
/**
 * Optional structured attributes panel for characters.
 *
 * Edits the `attributes.*` subtree on `AdvCharacter`, which is persisted into
 * the YAML frontmatter of the character's `.character.md` file.
 *
 * Design notes:
 * - The whole panel is opt-in: if the user never enables it, the character
 *   file stays visually identical to before.
 * - Template selection (universal / galgame / rpg / mystery) controls which groups of
 *   fields are rendered; a user can opt into multiple templates by keeping
 *   data on legacy fields.
 * - Runtime state (current affinity, HP, etc.) does NOT belong here — it
 *   goes into `useCharacterStateStore` via `AdvCharacter.dynamicState`.
 */
import type {
  AdvCharacter,
  AdvCharacterAttributes,
  AdvCharacterCustomField,
  AdvCharacterGalgameAttrs,
  AdvCharacterMysteryAttrs,
  AdvCharacterProfile,
  AdvCharacterRpgAttrs,
  AdvCharacterRpgStats,
  AdvCharacterTemplate,
} from '@advjs/types'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import TagsInput from './TagsInput.vue'
import { studioIcons } from './ui/icons'
import SButton from './ui/SButton.vue'
import SFormField from './ui/SFormField.vue'
import SIcon from './ui/SIcon.vue'
import SInput from './ui/SInput.vue'
import SList from './ui/SList.vue'
import SListHeader from './ui/SListHeader.vue'
import SListItem from './ui/SListItem.vue'
import SSegment from './ui/SSegment.vue'
import SSelect from './ui/SSelect.vue'
import SToggle from './ui/SToggle.vue'

/** Characters not allowed in a custom field key (anything non-word and not `-`). */
const RE_NON_KEY = /[^\w-]+/g
/** Leading / trailing underscores to strip after sanitization. */
const RE_WRAP_UNDERSCORE = /^_+|_+$/g

const { t } = useI18n()

const model = defineModel<AdvCharacter>({ required: true })

/** Whether the panel is enabled (i.e. we've initialized `attributes`). */
const enabled = computed({
  get: () => model.value.attributes !== undefined,
  set: (value) => {
    if (value && !model.value.attributes) {
      model.value = { ...model.value, attributes: { template: 'universal' } }
    }
    else if (!value && model.value.attributes) {
      const next = { ...model.value }
      delete next.attributes
      model.value = next
    }
  },
})

const attrs = computed<AdvCharacterAttributes>(() => model.value.attributes ?? {})

/** Helper: partially update `attributes` and propagate to the parent model. */
function patchAttrs(patch: Partial<AdvCharacterAttributes>) {
  model.value = {
    ...model.value,
    attributes: { ...attrs.value, ...patch },
  }
}

/** Helper: update a nested subtree (e.g. `profile`, `galgame.stats`). */
function patchProfile(patch: Partial<AdvCharacterProfile>) {
  patchAttrs({ profile: { ...(attrs.value.profile ?? {}), ...patch } })
}
function patchGalgame(patch: Partial<AdvCharacterGalgameAttrs>) {
  patchAttrs({ galgame: { ...(attrs.value.galgame ?? {}), ...patch } })
}
function patchRpg(patch: Partial<AdvCharacterRpgAttrs>) {
  patchAttrs({ rpg: { ...(attrs.value.rpg ?? {}), ...patch } })
}
function patchMystery(patch: Partial<AdvCharacterMysteryAttrs>) {
  patchAttrs({ mystery: { ...(attrs.value.mystery ?? {}), ...patch } })
}
function patchStats(patch: Partial<AdvCharacterRpgStats>) {
  const rpg = attrs.value.rpg ?? {}
  patchRpg({ stats: { ...(rpg.stats ?? {}), ...patch } })
}

const template = computed<AdvCharacterTemplate>(() => attrs.value.template ?? 'universal')

const templateItems = computed(() => [
  { key: 'universal', label: t('contentEditor.attributes.templates.universal') },
  { key: 'galgame', label: t('contentEditor.attributes.templates.galgame') },
  { key: 'rpg', label: t('contentEditor.attributes.templates.rpg') },
  { key: 'mystery', label: t('contentEditor.attributes.templates.mystery') },
])

function setTemplate(next: AdvCharacterTemplate) {
  patchAttrs({ template: next })
}

/** Input value -> `number | undefined`, treating empty string as "not set". */
function numberFromInput(raw: string | number | null | undefined): number | undefined {
  if (raw === '' || raw === null || raw === undefined)
    return undefined
  const n = typeof raw === 'number' ? raw : Number(raw)
  return Number.isFinite(n) ? n : undefined
}

/** Input value -> `string | undefined`, treating empty string as "not set". */
function stringFromInput(raw: string | number | null | undefined): string | undefined {
  if (raw === '' || raw === null || raw === undefined)
    return undefined
  return String(raw)
}

/** Two-way string binding helpers so template stays tidy. */
const profileAge = computed({
  get: () => attrs.value.profile?.age ?? '',
  set: (v: string | number) => patchProfile({ age: typeof v === 'number' ? v : stringFromInput(v) }),
})

const promptInject = computed({
  get: () => attrs.value.ai?.promptInject ?? true,
  set: (v: boolean) => patchAttrs({ ai: { ...(attrs.value.ai ?? {}), promptInject: v } }),
})

const aiVisibility = computed({
  get: () => attrs.value.ai?.visibility ?? 'public',
  set: (visibility: 'public' | 'gm-only') => patchAttrs({ ai: { ...(attrs.value.ai ?? {}), visibility } }),
})

const visibilityItems = computed(() => [
  { key: 'public', label: t('contentEditor.attributes.ai.visibilityPublic') },
  { key: 'gm-only', label: t('contentEditor.attributes.ai.visibilityGmOnly') },
])

// ─── Custom fields ───
// We store custom fields as a Record<string, AdvCharacterCustomField>, where
// the Record key is the stable identifier used in frontmatter and the value
// carries the display label + the actual data. The UI works on a flattened
// array view for easier list rendering.

type CustomValueType = 'string' | 'number' | 'tags'

const customTypeOptions = computed(() => [
  { value: 'string', label: t('contentEditor.attributes.custom.typeString') },
  { value: 'number', label: t('contentEditor.attributes.custom.typeNumber') },
  { value: 'tags', label: t('contentEditor.attributes.custom.typeTags') },
])

/** Flattened, ordered view of custom fields for UI rendering. */
interface CustomEntry {
  key: string
  label: string
  value: string | number | string[]
  type: CustomValueType
}

const customEntries = computed<CustomEntry[]>(() => {
  const custom = attrs.value.custom
  if (!custom)
    return []
  return Object.entries(custom).map(([key, field]) => ({
    key,
    label: field.label,
    value: field.value,
    type: detectCustomType(field.value),
  }))
})

function detectCustomType(value: AdvCharacterCustomField['value']): CustomValueType {
  if (Array.isArray(value))
    return 'tags'
  if (typeof value === 'number')
    return 'number'
  return 'string'
}

/** Default empty value for a given value type. */
function defaultValueFor(type: CustomValueType): AdvCharacterCustomField['value'] {
  if (type === 'number')
    return 0
  if (type === 'tags')
    return []
  return ''
}

/**
 * Persist custom fields back to attributes.
 *
 * Takes a plain map (key → CustomField) and strips the whole `custom` subtree
 * when empty so we don't write `custom: {}` to YAML.
 */
function writeCustom(next: Record<string, AdvCharacterCustomField>) {
  if (Object.keys(next).length === 0) {
    const rest = { ...attrs.value }
    delete rest.custom
    model.value = { ...model.value, attributes: rest }
  }
  else {
    patchAttrs({ custom: next })
  }
}

/** Sanitize user-entered key: lower-case, digits, dashes, underscores only. */
function sanitizeCustomKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(RE_NON_KEY, '_')
    .replace(RE_WRAP_UNDERSCORE, '')
}

// Local state for the "add custom field" mini-form.
const newCustomLabel = ref('')
const newCustomType = ref<CustomValueType>('string')
const newCustomError = ref<string>('')

function addCustomField() {
  newCustomError.value = ''
  const label = newCustomLabel.value.trim()
  if (!label) {
    newCustomError.value = 'labelRequired'
    return
  }
  const baseKey = sanitizeCustomKey(label) || 'field'
  const existing = attrs.value.custom ?? {}
  // Ensure uniqueness by suffixing _2 / _3 / ... if needed.
  let key = baseKey
  let suffix = 2
  while (key in existing) {
    key = `${baseKey}_${suffix}`
    suffix++
  }
  writeCustom({
    ...existing,
    [key]: { label, value: defaultValueFor(newCustomType.value) },
  })
  newCustomLabel.value = ''
  newCustomType.value = 'string'
}

function removeCustomField(key: string) {
  const existing = attrs.value.custom ?? {}
  const { [key]: _removed, ...rest } = existing
  writeCustom(rest)
}

function updateCustomField(key: string, patch: Partial<AdvCharacterCustomField>) {
  const existing = attrs.value.custom ?? {}
  const current = existing[key]
  if (!current)
    return
  writeCustom({ ...existing, [key]: { ...current, ...patch } })
}

function updateCustomType(key: string, type: CustomValueType) {
  // Switching value type resets the value to the new type's empty default, to
  // avoid mismatched runtime values sneaking into the YAML.
  updateCustomField(key, { value: defaultValueFor(type) })
}
</script>

<template>
  <div class="cap">
    <!-- ═══ Section header + master toggle ═══ -->
    <div class="cap-header">
      <div class="cap-header__title">
        <SIcon :icon="studioIcons.options" />
        <span>{{ t('contentEditor.attributes.title') }}</span>
      </div>
      <SToggle v-model="enabled" :aria-label="t('contentEditor.attributes.title')" />
    </div>
    <p class="cap-note">
      {{ t('contentEditor.attributes.hint') }}
    </p>

    <!-- Body only shown when enabled -->
    <div v-if="enabled" class="cap-body">
      <!-- ═══ Template selector ═══ -->
      <SSegment
        :model-value="template"
        :items="templateItems"
        class="cap-segment"
        @update:model-value="setTemplate($event as AdvCharacterTemplate)"
      />

      <!-- ═══ Universal: profile.* ═══ -->
      <div class="cap-section">
        <SListHeader class="cap-section__header">
          <span>{{ t('contentEditor.attributes.profile') }}</span>
        </SListHeader>
        <SList class="cap-list">
          <SListItem :interactive="false">
            <SFormField class="cap-field" :label="t('contentEditor.attributes.age')">
              <SInput
                :model-value="profileAge"
                :placeholder="t('contentEditor.attributes.agePlaceholder')"
                @update:model-value="profileAge = $event"
              />
            </SFormField>
          </SListItem>
          <SListItem :interactive="false">
            <SFormField class="cap-field" :label="t('contentEditor.attributes.gender')">
              <SInput
                :model-value="attrs.profile?.gender ?? ''"
                :placeholder="t('contentEditor.attributes.genderPlaceholder')"
                @update:model-value="patchProfile({ gender: stringFromInput($event) })"
              />
            </SFormField>
          </SListItem>
          <SListItem :interactive="false">
            <SFormField class="cap-field" :label="t('contentEditor.attributes.occupation')">
              <SInput
                :model-value="attrs.profile?.occupation ?? ''"
                :placeholder="t('contentEditor.attributes.occupationPlaceholder')"
                @update:model-value="patchProfile({ occupation: stringFromInput($event) })"
              />
            </SFormField>
          </SListItem>
          <SListItem :interactive="false">
            <SFormField class="cap-field" :label="t('contentEditor.attributes.personalityTags')">
              <TagsInput
                :model-value="attrs.profile?.personalityTags ?? []"
                :placeholder="t('contentEditor.attributes.personalityTagsPlaceholder')"
                @update:model-value="(v) => patchProfile({ personalityTags: v.length ? v : undefined })"
              />
            </SFormField>
          </SListItem>
          <SListItem :interactive="false">
            <SFormField class="cap-field" :label="t('contentEditor.attributes.appearanceSummary')">
              <SInput
                :model-value="attrs.profile?.appearanceSummary ?? ''"
                :placeholder="t('contentEditor.attributes.appearanceSummaryPlaceholder')"
                @update:model-value="patchProfile({ appearanceSummary: stringFromInput($event) })"
              />
            </SFormField>
          </SListItem>
        </SList>
      </div>

      <!-- ═══ Galgame: attributes.galgame.* ═══ -->
      <div v-if="template === 'galgame'" class="cap-section">
        <SListHeader class="cap-section__header">
          <span>{{ t('contentEditor.attributes.galgame.heading') }}</span>
        </SListHeader>
        <SList class="cap-list">
          <SListItem :interactive="false">
            <SFormField class="cap-field" :label="t('contentEditor.attributes.galgame.birthday')">
              <SInput
                :model-value="attrs.galgame?.birthday ?? ''"
                :placeholder="t('contentEditor.attributes.galgame.birthdayPlaceholder')"
                @update:model-value="patchGalgame({ birthday: stringFromInput($event) })"
              />
            </SFormField>
          </SListItem>
          <SListItem :interactive="false">
            <SFormField class="cap-field" :label="t('contentEditor.attributes.galgame.bloodType')">
              <SInput
                :model-value="attrs.galgame?.bloodType ?? ''"
                placeholder="A / B / AB / O"
                @update:model-value="patchGalgame({ bloodType: stringFromInput($event) })"
              />
            </SFormField>
          </SListItem>
          <SListItem :interactive="false">
            <SFormField class="cap-field" :label="t('contentEditor.attributes.galgame.zodiac')">
              <SInput
                :model-value="attrs.galgame?.zodiac ?? ''"
                :placeholder="t('contentEditor.attributes.galgame.zodiacPlaceholder')"
                @update:model-value="patchGalgame({ zodiac: stringFromInput($event) })"
              />
            </SFormField>
          </SListItem>
          <SListItem :interactive="false">
            <SFormField class="cap-field" :label="t('contentEditor.attributes.galgame.height')">
              <SInput
                :model-value="attrs.galgame?.height ?? ''"
                placeholder="160cm"
                @update:model-value="patchGalgame({ height: stringFromInput($event) })"
              />
            </SFormField>
          </SListItem>
          <SListItem :interactive="false">
            <SFormField class="cap-field" :label="t('contentEditor.attributes.galgame.likes')">
              <TagsInput
                :model-value="attrs.galgame?.likes ?? []"
                @update:model-value="(v) => patchGalgame({ likes: v.length ? v : undefined })"
              />
            </SFormField>
          </SListItem>
          <SListItem :interactive="false">
            <SFormField class="cap-field" :label="t('contentEditor.attributes.galgame.dislikes')">
              <TagsInput
                :model-value="attrs.galgame?.dislikes ?? []"
                @update:model-value="(v) => patchGalgame({ dislikes: v.length ? v : undefined })"
              />
            </SFormField>
          </SListItem>
          <SListItem :interactive="false">
            <SFormField
              class="cap-field"
              :label="t('contentEditor.attributes.galgame.affinityInitial')"
              :hint="t('contentEditor.attributes.galgame.affinityInitialHelper')"
            >
              <SInput
                type="number"
                :model-value="attrs.galgame?.affinityInitial ?? ''"
                placeholder="0"
                @update:model-value="patchGalgame({ affinityInitial: numberFromInput($event) })"
              />
            </SFormField>
          </SListItem>
        </SList>
      </div>

      <!-- ═══ RPG: attributes.rpg.* ═══ -->
      <div v-if="template === 'rpg'" class="cap-section">
        <SListHeader class="cap-section__header">
          <span>{{ t('contentEditor.attributes.rpg.heading') }}</span>
        </SListHeader>
        <SList class="cap-list">
          <SListItem :interactive="false">
            <SFormField class="cap-field" :label="t('contentEditor.attributes.rpg.race')">
              <SInput
                :model-value="attrs.rpg?.race ?? ''"
                :placeholder="t('contentEditor.attributes.rpg.racePlaceholder')"
                @update:model-value="patchRpg({ race: stringFromInput($event) })"
              />
            </SFormField>
          </SListItem>
          <SListItem :interactive="false">
            <SFormField class="cap-field" :label="t('contentEditor.attributes.rpg.class')">
              <SInput
                :model-value="attrs.rpg?.class ?? ''"
                :placeholder="t('contentEditor.attributes.rpg.classPlaceholder')"
                @update:model-value="patchRpg({ class: stringFromInput($event) })"
              />
            </SFormField>
          </SListItem>
          <SListItem :interactive="false">
            <SFormField class="cap-field" :label="t('contentEditor.attributes.rpg.level')">
              <SInput
                type="number"
                :model-value="attrs.rpg?.level ?? ''"
                placeholder="1"
                @update:model-value="patchRpg({ level: numberFromInput($event) })"
              />
            </SFormField>
          </SListItem>
        </SList>

        <!-- 6-dimensional stats grid -->
        <div class="cap-stats">
          <div v-for="stat in (['str', 'dex', 'int', 'con', 'wis', 'cha'] as const)" :key="stat" class="cap-stats__item">
            <span class="cap-stats__label">
              {{ t(`contentEditor.attributes.rpg.stats.${stat}`) }}
            </span>
            <SInput
              class="cap-stats__input"
              size="sm"
              type="number"
              :model-value="attrs.rpg?.stats?.[stat] ?? ''"
              placeholder="10"
              @update:model-value="patchStats({ [stat]: numberFromInput($event) })"
            />
          </div>
        </div>

        <SList class="cap-list">
          <SListItem :interactive="false">
            <SFormField
              class="cap-field"
              :label="t('contentEditor.attributes.rpg.hpInitial')"
              :hint="t('contentEditor.attributes.rpg.hpInitialHelper')"
            >
              <SInput
                type="number"
                :model-value="attrs.rpg?.hpInitial ?? ''"
                @update:model-value="patchRpg({ hpInitial: numberFromInput($event) })"
              />
            </SFormField>
          </SListItem>
          <SListItem :interactive="false">
            <SFormField class="cap-field" :label="t('contentEditor.attributes.rpg.mpInitial')">
              <SInput
                type="number"
                :model-value="attrs.rpg?.mpInitial ?? ''"
                @update:model-value="patchRpg({ mpInitial: numberFromInput($event) })"
              />
            </SFormField>
          </SListItem>
          <SListItem :interactive="false">
            <SFormField class="cap-field" :label="t('contentEditor.attributes.rpg.skills')">
              <TagsInput
                :model-value="attrs.rpg?.skills ?? []"
                @update:model-value="(v) => patchRpg({ skills: v.length ? v : undefined })"
              />
            </SFormField>
          </SListItem>
          <SListItem :interactive="false">
            <SFormField class="cap-field" :label="t('contentEditor.attributes.rpg.equipment')">
              <TagsInput
                :model-value="attrs.rpg?.equipment ?? []"
                @update:model-value="(v) => patchRpg({ equipment: v.length ? v : undefined })"
              />
            </SFormField>
          </SListItem>
          <SListItem :interactive="false">
            <SFormField class="cap-field" :label="t('contentEditor.attributes.rpg.alignment')">
              <SInput
                :model-value="attrs.rpg?.alignment ?? ''"
                :placeholder="t('contentEditor.attributes.rpg.alignmentPlaceholder')"
                @update:model-value="patchRpg({ alignment: stringFromInput($event) })"
              />
            </SFormField>
          </SListItem>
        </SList>
      </div>

      <!-- ═══ Mystery: attributes.mystery.* ═══ -->
      <div v-if="template === 'mystery'" class="cap-section">
        <SListHeader class="cap-section__header">
          <span>{{ t('contentEditor.attributes.mystery.heading') }}</span>
        </SListHeader>
        <SList class="cap-list">
          <SListItem :interactive="false">
            <SFormField class="cap-field" :label="t('contentEditor.attributes.mystery.publicIdentity')">
              <SInput
                :model-value="attrs.mystery?.publicIdentity ?? ''"
                :placeholder="t('contentEditor.attributes.mystery.publicIdentityPlaceholder')"
                @update:model-value="patchMystery({ publicIdentity: stringFromInput($event) })"
              />
            </SFormField>
          </SListItem>
          <SListItem :interactive="false">
            <SFormField class="cap-field" :label="t('contentEditor.attributes.mystery.secret')">
              <SInput
                :model-value="attrs.mystery?.secret ?? ''"
                :placeholder="t('contentEditor.attributes.mystery.secretPlaceholder')"
                @update:model-value="patchMystery({ secret: stringFromInput($event) })"
              />
            </SFormField>
          </SListItem>
          <SListItem :interactive="false">
            <SFormField class="cap-field" :label="t('contentEditor.attributes.mystery.motive')">
              <SInput
                :model-value="attrs.mystery?.motive ?? ''"
                :placeholder="t('contentEditor.attributes.mystery.motivePlaceholder')"
                @update:model-value="patchMystery({ motive: stringFromInput($event) })"
              />
            </SFormField>
          </SListItem>
          <SListItem :interactive="false">
            <SFormField class="cap-field" :label="t('contentEditor.attributes.mystery.alibi')">
              <SInput
                :model-value="attrs.mystery?.alibi ?? ''"
                :placeholder="t('contentEditor.attributes.mystery.alibiPlaceholder')"
                @update:model-value="patchMystery({ alibi: stringFromInput($event) })"
              />
            </SFormField>
          </SListItem>
          <SListItem :interactive="false">
            <SFormField class="cap-field" :label="t('contentEditor.attributes.mystery.clues')">
              <TagsInput
                :model-value="attrs.mystery?.clues ?? []"
                :placeholder="t('contentEditor.attributes.mystery.cluesPlaceholder')"
                @update:model-value="(v) => patchMystery({ clues: v.length ? v : undefined })"
              />
            </SFormField>
          </SListItem>
          <SListItem :interactive="false">
            <SFormField class="cap-field" :label="t('contentEditor.attributes.mystery.redHerrings')">
              <TagsInput
                :model-value="attrs.mystery?.redHerrings ?? []"
                :placeholder="t('contentEditor.attributes.mystery.redHerringsPlaceholder')"
                @update:model-value="(v) => patchMystery({ redHerrings: v.length ? v : undefined })"
              />
            </SFormField>
          </SListItem>
          <SListItem :interactive="false">
            <SFormField
              class="cap-field"
              :label="t('contentEditor.attributes.mystery.suspicionInitial')"
              :hint="t('contentEditor.attributes.mystery.suspicionInitialHelper')"
            >
              <SInput
                type="number"
                :model-value="attrs.mystery?.suspicionInitial ?? ''"
                @update:model-value="patchMystery({ suspicionInitial: numberFromInput($event) })"
              />
            </SFormField>
          </SListItem>
        </SList>
      </div>

      <!-- ═══ Custom: attributes.custom.* ═══ -->
      <div class="cap-section">
        <SListHeader class="cap-section__header">
          <span>{{ t('contentEditor.attributes.custom.heading') }}</span>
        </SListHeader>
        <p class="cap-note cap-note--sub">
          {{ t('contentEditor.attributes.custom.hint') }}
        </p>

        <!-- Existing custom fields -->
        <SList v-if="customEntries.length" class="cap-list">
          <SListItem v-for="entry in customEntries" :key="entry.key" :interactive="false" class="cap-custom-item">
            <div class="cap-custom">
              <div class="cap-custom__row cap-custom__row--head">
                <SFormField class="cap-field cap-custom__label" :label="t('contentEditor.attributes.custom.label')">
                  <SInput
                    :model-value="entry.label"
                    @update:model-value="updateCustomField(entry.key, { label: $event.trim() })"
                  />
                </SFormField>
                <SFormField class="cap-field cap-custom__type" :label="t('contentEditor.attributes.custom.type')">
                  <SSelect
                    :model-value="entry.type"
                    :options="customTypeOptions"
                    @update:model-value="updateCustomType(entry.key, $event as CustomValueType)"
                  />
                </SFormField>
                <SButton
                  variant="ghost"
                  size="sm"
                  class="cap-custom__remove"
                  :aria-label="t('common.delete')"
                  @click="removeCustomField(entry.key)"
                >
                  <SIcon :icon="studioIcons.trash" />
                </SButton>
              </div>
              <div class="cap-custom__row">
                <SFormField
                  v-if="entry.type === 'string'"
                  class="cap-field"
                  :label="t('contentEditor.attributes.custom.value')"
                >
                  <SInput
                    :model-value="entry.value as string"
                    @update:model-value="updateCustomField(entry.key, { value: $event })"
                  />
                </SFormField>
                <SFormField
                  v-else-if="entry.type === 'number'"
                  class="cap-field"
                  :label="t('contentEditor.attributes.custom.value')"
                >
                  <SInput
                    type="number"
                    :model-value="entry.value as number"
                    @update:model-value="updateCustomField(entry.key, { value: numberFromInput($event) ?? 0 })"
                  />
                </SFormField>
                <SFormField
                  v-else
                  class="cap-field cap-custom__tags"
                  :label="t('contentEditor.attributes.custom.value')"
                >
                  <TagsInput
                    :model-value="(entry.value as string[]) ?? []"
                    @update:model-value="(v) => updateCustomField(entry.key, { value: v })"
                  />
                </SFormField>
              </div>
              <div class="cap-custom__key">
                <code>{{ entry.key }}</code>
              </div>
            </div>
          </SListItem>
        </SList>

        <!-- Add-field mini form -->
        <div class="cap-custom-add">
          <SFormField class="cap-field cap-custom-add__label" :label="t('contentEditor.attributes.custom.newLabel')">
            <SInput
              v-model="newCustomLabel"
              :placeholder="t('contentEditor.attributes.custom.newLabelPlaceholder')"
            />
          </SFormField>
          <SFormField class="cap-field cap-custom-add__type" :label="t('contentEditor.attributes.custom.type')">
            <SSelect
              :model-value="newCustomType"
              :options="customTypeOptions"
              @update:model-value="newCustomType = $event as CustomValueType"
            />
          </SFormField>
          <SButton
            variant="primary"
            size="md"
            class="cap-custom-add__btn"
            :disabled="!newCustomLabel.trim()"
            @click="addCustomField"
          >
            <SIcon :icon="studioIcons.add" />
            {{ t('contentEditor.attributes.custom.add') }}
          </SButton>
        </div>
        <p v-if="newCustomError === 'labelRequired'" class="cap-note cap-note--error">
          {{ t('contentEditor.attributes.custom.labelRequired') }}
        </p>
      </div>

      <!-- ═══ AI control ═══ -->
      <div class="cap-section">
        <SListHeader class="cap-section__header">
          <span>{{ t('contentEditor.attributes.ai.heading') }}</span>
        </SListHeader>
        <SList class="cap-list">
          <SListItem :interactive="false">
            <div class="cap-ai-row">
              <span class="cap-ai-row__label">{{ t('contentEditor.attributes.ai.promptInject') }}</span>
              <SToggle v-model="promptInject" :aria-label="t('contentEditor.attributes.ai.promptInject')" />
            </div>
          </SListItem>
          <SListItem :interactive="false">
            <div class="cap-ai-row">
              <span class="cap-ai-row__label">{{ t('contentEditor.attributes.ai.visibility') }}</span>
              <SSegment
                :model-value="aiVisibility"
                :items="visibilityItems"
                class="cap-ai-visibility"
                @update:model-value="aiVisibility = $event as 'public' | 'gm-only'"
              />
            </div>
          </SListItem>
        </SList>
        <p class="cap-note cap-note--sub">
          {{ t('contentEditor.attributes.ai.promptInjectHelper') }}
        </p>
      </div>
    </div>
  </div>
</template>

<style scoped>
.cap {
  padding-bottom: env(safe-area-inset-bottom, var(--adv-space-md));
}

.cap-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--adv-space-sm);
  padding: var(--adv-space-md) var(--adv-space-md) 4px;
}

.cap-header__title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 700;
  font-size: var(--adv-font-body-sm);
  letter-spacing: 0.02em;
  text-transform: uppercase;
  color: var(--adv-text-primary);
}

.cap-note {
  display: block;
  margin: 0;
  padding: 0 var(--adv-space-md) var(--adv-space-sm);
  font-size: var(--adv-font-body-sm);
  color: var(--adv-text-tertiary);
  line-height: 1.4;
}

.cap-note--sub {
  padding-top: 4px;
}

.cap-ai-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--adv-space-md);
  width: 100%;
  flex-wrap: wrap;
}

.cap-ai-row__label {
  font-size: var(--adv-font-body);
  color: var(--adv-text-primary);
}

.cap-ai-visibility {
  min-width: 180px;
}

.cap-body {
  display: flex;
  flex-direction: column;
  gap: var(--adv-space-sm);
}

.cap-segment {
  display: flex;
  margin: 0 var(--adv-space-md);
}

.cap-section {
  margin-top: var(--adv-space-sm);
}

.cap-section__header {
  color: var(--adv-text-primary);
  font-weight: 700;
  font-size: var(--adv-font-body-sm);
  letter-spacing: 0.02em;
  text-transform: uppercase;
}

.cap-list {
  background: transparent;
}

.cap-field {
  width: 100%;
}

.cap-field :deep(.s-form-field__control > *) {
  flex: 1;
  min-width: 0;
  width: 100%;
}

/* Six-stat compact grid */
.cap-stats {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
  padding: var(--adv-space-sm) var(--adv-space-md);
}

.cap-stats__item {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 6px 8px;
  border: 1px solid var(--adv-border-subtle);
  border-radius: var(--adv-radius-md);
  background: var(--adv-surface-card);
}

.cap-stats__label {
  font-size: var(--adv-font-caption);
  text-transform: uppercase;
  color: var(--adv-text-tertiary);
  letter-spacing: 0.08em;
  font-weight: 600;
}

.cap-stats__input {
  font-size: var(--adv-font-body);
  font-weight: 600;
}

@media (max-width: 375px) {
  .cap-stats {
    grid-template-columns: repeat(2, 1fr);
  }
}

/* ═══ Custom fields ═══ */
.cap-note--error {
  color: var(--adv-danger);
}

.cap-custom {
  width: 100%;
  padding: var(--adv-space-xs) 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.cap-custom__row {
  display: flex;
  gap: 8px;
  align-items: flex-end;
  width: 100%;
}

.cap-custom__row--head {
  /* label grows, type is fixed, remove button hugs the right. */
  align-items: flex-end;
}

.cap-custom__label {
  flex: 1 1 auto;
  min-width: 0;
}

.cap-custom__type {
  flex: 0 0 120px;
}

.cap-custom__remove {
  color: var(--adv-danger);
  min-width: 40px;
  min-height: 40px;
}

.cap-custom__remove:hover:not(:disabled) {
  background: var(--adv-danger-light);
  color: var(--adv-danger);
}

.cap-custom__tags {
  width: 100%;
}

.cap-custom__key {
  font-size: var(--adv-font-caption);
  color: var(--adv-text-tertiary);
  font-family: var(--adv-font-mono, monospace);
}

.cap-custom__key code {
  background: var(--adv-surface-elevated);
  padding: 1px 6px;
  border-radius: var(--adv-radius-xs);
}

.cap-custom-add {
  display: flex;
  gap: 8px;
  align-items: flex-end;
  padding: var(--adv-space-sm) var(--adv-space-md);
  border: 2px dashed var(--adv-border-subtle);
  border-radius: var(--adv-radius-lg);
  margin: var(--adv-space-sm) var(--adv-space-md) 0;
  background: var(--adv-surface-card);
}

.cap-custom-add__label {
  flex: 1 1 auto;
  min-width: 0;
}

.cap-custom-add__type {
  flex: 0 0 120px;
}

.cap-custom-add__btn {
  flex: 0 0 auto;
  min-height: 40px;
}

@media (max-width: 480px) {
  .cap-custom-add,
  .cap-custom__row--head {
    flex-wrap: wrap;
  }
  .cap-custom-add__btn {
    width: 100%;
  }
}
</style>
