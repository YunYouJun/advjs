import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { resolveStudioIcon, studioIcons } from '../components/ui/icons'
import SIcon from '../components/ui/SIcon.vue'
import SModal from '../components/ui/SModal.vue'
import SRadioGroup from '../components/ui/SRadioGroup.vue'
import SSearchbar from '../components/ui/SSearchbar.vue'
import SSpinner from '../components/ui/SSpinner.vue'
import SToggle from '../components/ui/SToggle.vue'
import StudioOverlayHost from '../components/ui/StudioOverlayHost.vue'
import {
  resetStudioOverlays,
  resolveActiveActionSheet,
  resolveActiveAlert,
  showActionSheet,
  showAlert,
  showToast,
  studioOverlayState,
} from '../composables/useStudioOverlay'

afterEach(() => {
  resetStudioOverlays()
  vi.useRealTimers()
})

describe('studio UI primitives (de-Ionic M1)', () => {
  it('resolves all registered Studio icon keys to static i-ri-* classes', () => {
    const entries = Object.entries(studioIcons)
    expect(entries.length).toBeGreaterThanOrEqual(120)
    for (const [key, cls] of entries) {
      expect(cls).toMatch(/^i-ri-/)
      expect(resolveStudioIcon(key)).toBe(cls)
    }
    const wrapper = mount(SIcon, { props: { icon: 'play', label: 'Play story' } })
    expect(wrapper.find('span').classes()).toContain('i-ri-play-line')
    expect(wrapper.find('span').attributes('role')).toBe('img')
    expect(wrapper.find('span').attributes('aria-label')).toBe('Play story')
  })

  it('toggles SToggle and emits update:modelValue', async () => {
    const wrapper = mount(SToggle, {
      props: { modelValue: false, ariaLabel: 'Dark mode' },
    })
    const btn = wrapper.find('button')
    expect(btn.attributes('role')).toBe('switch')
    await btn.trigger('click')
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual([true])
  })

  it('selects options in SRadioGroup', async () => {
    const wrapper = mount(SRadioGroup, {
      props: {
        modelValue: 'a',
        options: [
          { value: 'a', label: 'Option A' },
          { value: 'b', label: 'Option B', description: 'Second choice' },
        ],
      },
    })
    const radios = wrapper.findAll('[role="radio"]')
    expect(radios).toHaveLength(2)
    await radios[1]!.trigger('click')
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual(['b'])
  })

  it('updates and clears SSearchbar', async () => {
    const wrapper = mount(SSearchbar, {
      props: { modelValue: 'alice', placeholder: 'Search' },
    })
    const clearBtn = wrapper.find('button[aria-label="Clear search"]')
    expect(clearBtn.exists()).toBe(true)
    await clearBtn.trigger('click')
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual([''])
    expect(wrapper.emitted('clear')).toHaveLength(1)
  })

  it('renders accessible SSpinner and SModal', async () => {
    const spinner = mount(SSpinner, { props: { label: 'Loading project' } })
    expect(spinner.attributes('role')).toBe('status')

    const modal = mount(SModal, {
      props: { open: true, title: 'Settings' },
      slots: { default: '<p>Modal body</p>' },
      attachTo: document.body,
    })
    await nextTick()
    expect(document.body.textContent).toContain('Modal body')
    expect(document.body.querySelector('[role="dialog"]')).not.toBeNull()
    modal.unmount()
  })

  it('manages toast auto-dismiss, alert prompt values, and action sheet selection', async () => {
    vi.useFakeTimers()
    const host = mount(StudioOverlayHost, {
      global: { stubs: { teleport: true } },
    })

    showToast({ message: 'Saved', color: 'success', duration: 1000 })
    await nextTick()
    expect(studioOverlayState.toasts).toHaveLength(1)
    expect(host.text()).toContain('Saved')

    vi.advanceTimersByTime(1000)
    await nextTick()
    expect(studioOverlayState.toasts).toHaveLength(0)

    const alertPromise = showAlert({
      header: 'Rename',
      inputs: [{ name: 'title', value: 'Old' }],
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        { text: 'Save', role: 'confirm' },
      ],
    })
    await nextTick()
    expect(studioOverlayState.alert?.header).toBe('Rename')
    studioOverlayState.alert!.values.title = 'New Title'
    await resolveActiveAlert(studioOverlayState.alert!.buttons[1])
    await expect(alertPromise).resolves.toEqual({
      role: 'confirm',
      data: { title: 'New Title' },
    })

    const sheetPromise = showActionSheet<{ slug: string }>({
      header: 'Export',
      buttons: [
        { text: 'Markdown', data: { slug: 'md' } },
        { text: 'Cancel', role: 'cancel' },
      ],
    })
    await nextTick()
    await resolveActiveActionSheet(studioOverlayState.actionSheet!.buttons[0])
    await expect(sheetPromise).resolves.toEqual({
      role: 'selected',
      data: { slug: 'md' },
    })
  })
})
