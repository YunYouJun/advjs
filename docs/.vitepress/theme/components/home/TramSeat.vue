<script setup lang="ts">
import { useId } from 'vue'
import { createRandom } from '../../composables/home'

defineProps<{ returned: boolean, waterRing: boolean }>()
const id = useId()
const random = createRandom(199707)
const showers = Array.from({ length: 135 }, () => ({
  x: 65 + random() * 331,
  y: 18 + random() * 176,
  height: 1 + random() ** 3 * 17,
  opacity: 0.12 + random() * 0.45,
}))
const windows = Array.from({ length: 65 }, () => ({
  x: 68 + 9 * Math.floor(random() * 36),
  y: 110 + 8 * Math.floor(random() * 7),
  opacity: 0.15 + random() * 0.8,
}))
</script>

<template>
  <svg viewBox="0 0 450 320" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>
      <linearGradient :id="`${id}-sky`" x2="0" y2="1">
        <stop stop-color="#11253a" />
        <stop offset="1" stop-color="#406179" />
      </linearGradient>
      <linearGradient :id="`${id}-frame`">
        <stop stop-color="#d2af7d" />
        <stop offset=".28" stop-color="#847562" />
        <stop offset="1" stop-color="#3b4046" />
      </linearGradient>
      <linearGradient :id="`${id}-seat`" x2=".15" y2="1">
        <stop stop-color="#577d7a" />
        <stop offset=".12" stop-color="#2e5659" />
        <stop offset="1" stop-color="#112b34" />
      </linearGradient>
      <clipPath :id="`${id}-glass`"><rect x="62" y="18" width="323" height="172" rx="22" /></clipPath>
    </defs>
    <rect width="450" height="320" :fill="`url(#${id}-frame)`" />
    <path fill="#192b39" stroke="#282b2b" stroke-width="8" d="M-10 18H14V190H-10M460 18H430Q409 18 409 40V168Q409 190 430 190H460" />
    <path d="M0 11H450M392 0V211M0 195H38" fill="none" stroke="#292c30" stroke-width="2" />
    <rect x="57" y="13" width="333" height="182" rx="27" fill="#131e26" stroke="#ccb78d" />
    <g :clip-path="`url(#${id}-glass)`">
      <rect x="62" y="18" width="323" height="172" :fill="`url(#${id}-sky)`" />
      <path fill="#253d50" d="M62 90h22v-17h20v34h25v11h60v-14h13V91h24v30h41V74h20V58h24v37h35v-8h39v105H62Z" />
      <path fill="#152a3e" d="M62 105h37v42h20v-9h41v-16h58v-16h35v12h48V98h22V82h12V78h38V52h14v140H62Z" />
      <g fill="#ffd18d">
        <rect v-for="(w, i) in windows" :key="i" :x="w.x" :y="w.y" :opacity="w.opacity" width="3" height="4" />
        <path d="M344 86h5v7h-5zM351 86h5v7h-5zM91 112h3v5h-3z" />
      </g>
      <path fill="#0e2030" d="M62 162Q131 145 267 162L386 181V198H62Z" />
      <g stroke="#0c1c2b" fill="none">
        <path d="M165 192V41M120 165V79M101 160V104" stroke-width="3" />
        <path d="M61 57H202M77 94H141M81 111H114M163 81L193 57M121 108L140 94M78 57L165 92L355 3M164 57L209 18M65 97L122 115L386 40" />
        <path d="M148 154Q71 160 365 201M145 154Q65 160 243 197" stroke="#b9b798" stroke-width="1.2" />
        <path d="M148 158L167 209M134 164L158 196" stroke="#e0a865" stroke-dasharray="3 5" />
      </g>
      <g stroke="#d6eafb" stroke-width=".75" stroke-linecap="round">
        <path v-for="(r, i) in showers" :key="i" :d="`M${r.x} ${r.y}l-1 ${r.height}`" :opacity="r.opacity" />
      </g>
      <path fill="#f1d9b5" opacity=".065" d="M58 16h98L62 177ZM188 16h18L96 190H78Z" />
    </g>
    <path stroke="#17202b" stroke-width="9" d="M328 0V42" />
    <path stroke="#b68f57" stroke-width="6" d="M328 0V42" />
    <path stroke="#e6cea4" stroke-width="5" fill="none" d="M321 41Q328 33 335 41L343 59Q345 68 337 68H319Q311 68 313 59Z" />
    <path :fill="`url(#${id}-seat)`" stroke="#1d3439" stroke-width="3" d="M43 313L55 231Q57 204 81 204L454 201V321H34Z" />
    <path :fill="`url(#${id}-seat)`" d="M28 322Q34 293 64 293H451V322Z" />
    <path stroke="#172e35" opacity=".85" fill="none" d="M173 205Q158 209 155 293Q143 296 140 320M282 204Q272 212 271 293L268 321M391 203L392 293Q403 300 407 320" />
    <path stroke="#f6d9a2" opacity=".3" fill="none" d="M54 219Q62 206 90 206H237M35 308Q44 299 65 299H204" />
    <path stroke="#302f30" stroke-width="13" d="M28 0V320M28 214L60 207" />
    <path stroke="#bc9c75" stroke-width="9" d="M28 0V320M28 214L60 207" />
    <path stroke="#ffdfad" stroke-width="2" d="M26 0V320M28 212L60 205" />
    <g class="trace water-ring" :class="{ absent: !waterRing }" fill="none" stroke="#b4d8d2">
      <ellipse cx="279" cy="302" rx="28" ry="6" fill="#08161c" fill-opacity=".35" stroke-width="1.4" stroke-opacity=".65" />
      <ellipse cx="280" cy="302" rx="25" ry="4.5" stroke-dasharray="32 8 16 12" opacity=".38" />
      <ellipse cx="318" cy="306" rx="3" ry="1" opacity=".5" />
    </g>
    <g class="trace" :class="{ absent: returned }" transform="translate(279 302) rotate(30)" stroke-linejoin="round">
      <path fill="#06131f" opacity=".36" d="M0 0L24 -129L47 -130L21 -17Z" />
      <path d="M0 0V-157Q0 -171 12 -171Q24 -171 24 -157" fill="none" stroke="#e9e4d7" stroke-width="6" stroke-linecap="round" />
      <g stroke="#e1eeee" stroke-width="1.2">
        <path fill="#85a5bb" fill-opacity=".65" d="M0 -1L-25 -115Q-15 -119 -13 -130Q-4 -127 0 -135Q7 -125 14 -131Q16 -121 25 -116Z" />
        <path fill="#f5ffff" fill-opacity=".12" d="M0 -2L-13 -130L-7 -119L0 -135L6 -120L14 -131Z" />
        <path d="M-4 -19H4M-15 -79L-11 -58M17 -81L13 -66" />
      </g>
      <path d="M0 -132Q16 -151 32 -119" stroke="#bd9c69" fill="none" />
      <g transform="translate(31 -120) rotate(-37)">
        <path fill="#ead9b5" d="M-6 4L-3 0H4L7 4V22H-6Z" />
        <circle cy="4" r="1.5" fill="#775f44" />
        <path stroke="#ab916a" stroke-width="1" d="M-3 10H4M-3 13H4M-3 16H1" />
      </g>
    </g>
  </svg>
</template>

<style scoped>
.trace {
  transition: opacity 520ms ease;
}

.absent {
  opacity: 0;
}

@media (prefers-reduced-motion: no-preference) {
  .water-ring:not(.absent) {
    transition-delay: 450ms;
  }
}

@media (prefers-reduced-motion: reduce) {
  .trace {
    transition: none;
  }
}
</style>
