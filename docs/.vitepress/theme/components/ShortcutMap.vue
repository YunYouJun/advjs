<script setup lang="ts">
import { shallowRef } from 'vue'

interface Shortcut {
  action: string
  keys: string[]
  mouse?: string
  pad?: string
}

const shortcuts: Shortcut[] = [
  { action: '推进对白', keys: ['Space', 'Enter'], mouse: '点击对白', pad: 'A' },
  { action: '按住快进', keys: ['Ctrl'] },
  { action: '自动播放', keys: ['A'], pad: 'X' },
  { action: '隐藏 / 显示界面', keys: ['H'], mouse: '右键' },
  { action: '回看', keys: ['L'], mouse: '滚轮上滑', pad: 'Y' },
  { action: '快速存档', keys: ['S', 'F5'] },
  { action: '快速读档', keys: ['F9'] },
  { action: '设置菜单', keys: ['Esc'] },
  { action: '关闭菜单，否则回退', keys: [], pad: 'B' },
  { action: '在选项和菜单之间移动', keys: ['Tab'], pad: '方向键' },
]

const selected = shallowRef(shortcuts[0])
const keyboard = new Map(shortcuts.flatMap(item => item.keys.map(key => [key, item] as const)))
const rows = [
  'Esc F1 F2 F3 F4 F5 F6 F7 F8 F9 F10 F11 F12',
  '~ 1 2 3 4 5 6 7 8 9 0 - = ⌫',
  'Tab Q W E R T Y U I O P [ ] \\',
  'Caps A S D F G H J K L ; \' Enter',
  'Shift Z X C V B N M , . / Shift',
  'Ctrl ◆ Alt Space Alt ◆ Ctrl',
].map(row => row.split(' '))
const widths: Record<string, number> = { 'Tab': 1.5, 'Caps': 1.8, 'Enter': 2.2, 'Shift': 2.5, 'Space': 6, 'Ctrl': 1.5, '⌫': 2 }

function inputs(item: Shortcut) {
  return [...item.keys, item.mouse].filter(Boolean).join('、')
}
</script>

<template>
  <div class="shortcut-map">
    <div class="devices">
      <div class="pad" role="group" aria-label="标准布局手柄">
        <svg viewBox="0 0 360 180" aria-hidden="true">
          <path d="M46 35 Q52 6 92 7 L124 19 H236 L268 7 Q308 6 314 35" fill="#35435a" />
          <path d="M110 21 Q60 3 37 46 C22 76 1 167 28 175 Q49 182 88 136 Q96 129 115 130 H245 Q264 129 272 136 Q311 182 332 175 C359 167 338 76 323 46 Q300 3 250 21 Z" fill="var(--shell)" stroke="#889ab3" stroke-width="2" />
          <g fill="#53637b" stroke="#98abc1" stroke-width="4">
            <circle cx="78" cy="62" r="23" />
            <circle cx="216" cy="96" r="23" />
          </g>
          <g fill="#344258">
            <circle cx="78" cy="62" r="16" />
            <circle cx="216" cy="96" r="16" />
            <rect x="135" y="51" width="16" height="8" rx="4" />
            <rect x="209" y="51" width="16" height="8" rx="4" />
          </g>
          <circle cx="180" cy="55" r="12" fill="var(--vp-c-brand-1)" />
          <path d="M174 60 L180 49 L186 60" stroke="var(--vp-c-bg)" stroke-width="3" fill="none" />
        </svg>
        <template v-for="item in shortcuts" :key="item.action">
          <button
            v-if="item.pad" :data-pad="item.pad" :aria-pressed="selected === item"
            :aria-label="`手柄 ${item.pad}，${item.action}`" @click="selected = item"
          >
            {{ item.pad === '方向键' ? '✚' : item.pad }}
          </button>
        </template>
      </div>
      <div class="readout" aria-live="polite" aria-atomic="true">
        <strong>{{ selected.action }}</strong>
        <span v-if="selected.pad">手柄 {{ selected.pad }}</span>
        <span v-if="selected.keys.length">键盘 {{ selected.keys.join('、') }}</span>
        <span v-if="selected.mouse">{{ selected.mouse }}</span>
      </div>
      <div class="keyboard" role="group" aria-label="键盘">
        <div v-for="row in rows" :key="row[0]" class="key-row">
          <template v-for="(key, index) in row" :key="index">
            <button
              v-if="keyboard.has(key)" :style="{ flexGrow: widths[key] }"
              :aria-label="`键盘 ${key}，${keyboard.get(key)?.action}`"
              :aria-pressed="selected === keyboard.get(key)" @click="selected = keyboard.get(key)!"
            >
              {{ key }}
            </button>
            <span v-else aria-hidden="true" :style="{ flexGrow: widths[key] }">{{ key }}</span>
          </template>
        </div>
      </div>
    </div>
    <table>
      <thead>
        <tr><th>操作</th><th>键盘与鼠标</th><th>手柄（标准布局）</th></tr>
      </thead>
      <tbody>
        <tr v-for="item in shortcuts" :key="item.action" :class="{ active: selected === item }" @click="selected = item">
          <td>
            <button :aria-pressed="selected === item">
              {{ item.action }}
            </button>
          </td>
          <td>{{ inputs(item) || '—' }}</td>
          <td>{{ item.pad || '—' }}</td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.shortcut-map {
  container-type: inline-size;
  --shell: color-mix(in srgb, var(--vp-c-bg) 84%, #8098ba);
}

.devices {
  background: var(--vp-c-bg-soft);
  border: 1px solid var(--vp-c-divider);
  border-radius: 14px;
  padding: 12px 3% 4%;
}

.pad {
  position: relative;
  width: min(100%, 360px);
  margin: auto;
  container-type: inline-size;
}

.pad svg {
  display: block;
  width: 100%;
}

.devices button {
  background: color-mix(in srgb, var(--vp-c-bg) 88%, var(--vp-c-brand-1));
  color: var(--vp-c-brand-1);
  border: 1px solid currentColor;
  font-weight: 700;
  box-shadow: 0 2px var(--vp-c-brand-1);
}

.pad button {
  position: absolute;
  translate: -50% -50%;
  width: 8.6%;
  aspect-ratio: 1;
  border-radius: 50%;
  font-size: 4.5cqi;
  line-height: 1;
}

[data-pad='Y'] {
  left: 79%;
  top: 23%;
}
[data-pad='X'] {
  left: 70.5%;
  top: 42%;
}
[data-pad='B'] {
  left: 87.5%;
  top: 42%;
}
[data-pad='A'] {
  left: 79%;
  top: 61%;
}

.pad [data-pad='方向键'] {
  left: 39%;
  top: 52%;
  width: 14%;
  font-size: 11cqi;
}

.readout {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  align-items: center;
  gap: 0 16px;
  font-size: 14px;
  line-height: 24px;
  min-height: 54px;
}

.readout strong {
  color: var(--vp-c-brand-1);
}

.keyboard {
  background: var(--shell);
  border: 1px solid var(--vp-c-divider);
  border-radius: 9px;
  padding: 1.5%;
  font-size: clamp(10px, 2cqi, 14px);
}

.key-row {
  display: flex;
  gap: 0.7cqi;
}

.key-row + .key-row {
  margin-top: max(5px, 0.85cqi);
}

.key-row > * {
  flex: 1 0 0;
  min-width: 0;
  text-align: center;
  border-radius: 4px;
  line-height: clamp(24px, 5cqi, 36px);
}

.key-row span {
  background: var(--vp-c-bg);
  color: var(--vp-c-text-2);
  box-shadow: 0 2px var(--vp-c-divider);
}

.devices button[aria-pressed='true'] {
  background: var(--vp-c-brand-1);
  color: var(--vp-c-bg);
  box-shadow: none;
  transform: translateY(2px);
}

.shortcut-map button:is(:hover, :focus-visible) {
  outline: 2px solid var(--vp-c-brand-1);
  outline-offset: 2px;
}

.shortcut-map table {
  display: table;
  width: 100%;
}

tbody tr {
  cursor: pointer;
}

td button {
  text-align: left;
}

.shortcut-map tbody tr:is(.active, :hover) {
  background: var(--vp-c-brand-soft);
}

.active button {
  color: var(--vp-c-brand-1);
  font-weight: bold;
}

@container (max-width: 480px) {
  .keyboard span {
    font-size: 0;
  }

  .key-row button {
    min-width: 25px;
    line-height: 30px;
    font-size: 11px;
  }

  .key-row button:last-child {
    min-width: 36px;
  }

  .readout {
    gap: 0 10px;
    font-size: 13px;
    margin: 6px 0;
  }

  .readout strong {
    width: 100%;
    text-align: center;
  }

  .shortcut-map :is(th, td) {
    padding: 6px;
    font-size: 13px;
  }
}
</style>
