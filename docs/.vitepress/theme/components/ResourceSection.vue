<script setup lang="ts">
import type { ResourceSectionId } from '../data/resources'
import { withBase } from 'vitepress'
import { computed, useId } from 'vue'
import { resourceSections } from '../data/resources'

const props = defineProps<{
  section: ResourceSectionId
}>()

const gradientId = `advjs-official-mark-${useId()}`
const sectionData = computed(() => resourceSections[props.section])

function isExternal(href?: string) {
  return Boolean(href && /^https?:\/\//.test(href))
}

function resolveHref(href: string) {
  return isExternal(href) ? href : withBase(href)
}
</script>

<template>
  <div class="resource-section">
    <div v-if="sectionData.official?.length" class="official-strip">
      <div class="official-eyebrow">
        <svg class="adv-mark" viewBox="0 0 24 24" aria-hidden="true">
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
        <span>ADV.JS 官方接入</span>
      </div>

      <div class="card-grid official-grid">
        <component
          :is="item.href ? 'a' : 'div'"
          v-for="item in sectionData.official"
          :key="item.name"
          class="resource-card is-official"
          :class="{ 'is-link': Boolean(item.href) }"
          :href="item.href ? resolveHref(item.href) : undefined"
          :target="isExternal(item.href) ? '_blank' : undefined"
          :rel="isExternal(item.href) ? 'noopener noreferrer' : undefined"
        >
          <span
            class="icon-box"
            :style="item.accent ? { '--icon-accent': item.accent } : undefined"
            aria-hidden="true"
          >
            <span :class="item.icon" class="icon-glyph" />
          </span>

          <div class="card-body">
            <div class="card-top">
              <span class="card-name" :class="{ 'is-code': item.isCode }">
                {{ item.name }}
              </span>
              <span v-if="item.tag" class="card-tag">{{ item.tag }}</span>
              <span
                v-if="item.href"
                class="card-arrow"
                :class="isExternal(item.href) ? 'i-ri-arrow-right-up-line' : 'i-ri-arrow-right-line'"
                aria-hidden="true"
              />
            </div>
            <p class="card-desc">
              {{ item.desc }}
            </p>
          </div>
        </component>
      </div>
    </div>

    <div
      v-for="(group, groupIdx) in sectionData.groups"
      :key="group.title || groupIdx"
      class="resource-group"
    >
      <div v-if="group.title" class="group-eyebrow">
        {{ group.title }}
      </div>

      <div class="card-grid">
        <component
          :is="item.href ? 'a' : 'div'"
          v-for="item in group.items"
          :key="item.name"
          class="resource-card"
          :class="{ 'is-link': Boolean(item.href) }"
          :href="item.href ? resolveHref(item.href) : undefined"
          :target="isExternal(item.href) ? '_blank' : undefined"
          :rel="isExternal(item.href) ? 'noopener noreferrer' : undefined"
        >
          <span
            class="icon-box"
            :style="item.accent ? { '--icon-accent': item.accent } : undefined"
            aria-hidden="true"
          >
            <span :class="item.icon" class="icon-glyph" />
          </span>

          <div class="card-body">
            <div class="card-top">
              <span class="card-name" :class="{ 'is-code': item.isCode }">
                {{ item.name }}
              </span>
              <span v-if="item.tag" class="card-tag">{{ item.tag }}</span>
              <span
                v-if="item.href"
                class="card-arrow"
                :class="isExternal(item.href) ? 'i-ri-arrow-right-up-line' : 'i-ri-arrow-right-line'"
                aria-hidden="true"
              />
            </div>
            <p class="card-desc">
              {{ item.desc }}
            </p>
          </div>
        </component>
      </div>
    </div>
  </div>
</template>

<style scoped>
.resource-section {
  container-type: inline-size;
  margin: 14px 0 20px;
}

.official-strip {
  margin-bottom: 14px;
  border: 1px solid color-mix(in srgb, var(--vp-c-brand-1) 20%, var(--vp-c-divider));
  border-radius: 10px;
  background: color-mix(in srgb, var(--vp-c-brand-1) 5%, var(--vp-c-bg-soft));
  padding: 12px 14px 14px;
}

.official-eyebrow {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 10px;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.02em;
  color: var(--vp-c-brand-1);
}

.adv-mark {
  width: 15px;
  height: 15px;
  flex-shrink: 0;
}

.resource-group + .resource-group {
  margin-top: 14px;
}

.group-eyebrow {
  margin: 14px 0 8px;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.02em;
  color: var(--vp-c-text-3);
}

.resource-group:first-child > .group-eyebrow {
  margin-top: 4px;
}

.card-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 10px;
}

@container (min-width: 540px) {
  .card-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

.resource-card {
  display: flex;
  align-items: flex-start;
  gap: 11px;
  min-width: 0;
  padding: 11px 13px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 10px;
  background: var(--vp-c-bg-elv, var(--vp-c-bg));
  color: var(--vp-c-text-1);
  text-decoration: none;
  transition:
    border-color 0.18s ease,
    transform 0.18s ease,
    box-shadow 0.18s ease;
}

.resource-card.is-official {
  background: var(--vp-c-bg);
}

.resource-card.is-link:hover {
  border-color: var(--vp-c-brand-1);
  color: var(--vp-c-text-1);
  transform: translateY(-1px);
  box-shadow: 0 4px 14px color-mix(in srgb, var(--vp-c-brand-1) 8%, transparent);
}

.resource-card.is-link:focus-visible {
  outline: 2px solid var(--vp-c-brand-1);
  outline-offset: 2px;
}

.icon-box {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border-radius: 8px;
  border: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg-soft);
  color: var(--icon-accent, var(--vp-c-text-1));
  flex-shrink: 0;
  margin-top: 1px;
}

:global(.dark) .icon-box {
  color: color-mix(in srgb, var(--icon-accent, var(--vp-c-text-1)) 78%, white);
}

.icon-glyph {
  font-size: 17px;
}

.card-body {
  flex: 1 1 auto;
  min-width: 0;
}

.card-top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 6px;
  min-width: 0;
  margin-bottom: 3px;
}

.card-name {
  font-size: 13.5px;
  font-weight: 600;
  line-height: 1.35;
  color: var(--vp-c-text-1);
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.card-name.is-code {
  padding: 0 5px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 4px;
  background: var(--vp-c-bg-soft);
  font-family: var(--vp-font-family-mono);
  font-size: 11px;
  font-weight: 500;
}

.card-tag {
  flex-shrink: 0;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--vp-c-bg-soft);
  border: 1px solid var(--vp-c-divider);
  font-size: 10.5px;
  line-height: 1.4;
  color: var(--vp-c-text-3);
  white-space: nowrap;
}

.card-arrow {
  margin-left: auto;
  font-size: 14px;
  color: var(--vp-c-text-3);
  flex-shrink: 0;
  transition:
    color 0.18s ease,
    transform 0.18s ease;
}

.resource-card.is-link:hover .card-arrow {
  color: var(--vp-c-brand-1);
  transform: translate(1px, -1px);
}

.card-desc {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.45;
  color: var(--vp-c-text-2);
}

@media (prefers-reduced-motion: reduce) {
  .resource-card,
  .card-arrow {
    transition: none;
  }

  .resource-card.is-link:hover,
  .resource-card.is-link:hover .card-arrow {
    transform: none;
  }
}
</style>
