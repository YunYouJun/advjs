import { speak, useAdvContext, useSettingsStore } from '@advjs/client'
import { resolveCharacterAvatar } from '@advjs/core'
import { computed, shallowRef, unref, watch } from 'vue'
import { dialogueSpeaker } from '../runtime/dialogue-speaker'

export function useAdvDialogBox() {
  const { $adv } = useAdvContext()
  const settings = useSettingsStore()

  const curDialog = computed(() => {
    const node = $adv.store.current
    if (!node || (node.kind !== 'dialog' && node.kind !== 'text'))
      return null
    return {
      character: typeof node.data?.character === 'string' ? node.data.character : '',
      text: typeof node.data?.text === 'string' ? node.data.text : '',
    }
  })

  watch(curDialog, (dialog) => {
    if (!settings.storage.speech || !dialog?.text)
      return
    const { lang, voiceURI } = settings.storage.speechOptions
    if (typeof speechSynthesis !== 'undefined')
      speechSynthesis.cancel()
    speak(dialog.text, unref((typeof lang === 'function' ? lang() : lang)) || 'zh-CN', voiceURI)
  })

  const printed = shallowRef(false)
  const animation = shallowRef(true)
  watch(() => $adv.store.current?.id, () => {
    printed.value = false
    animation.value = true
  })

  async function next() {
    if (!printed.value) {
      printed.value = true
      return
    }
    await $adv.runtime.next()
  }

  const curCharacter = computed(() => {
    const name = curDialog.value?.character ?? ''
    const node = $adv.store.current
    if (node?.kind !== 'dialog' || node.data?.speakerId === 'narrator')
      return
    return dialogueSpeaker($adv.gameConfig.value.characters, node) ?? (name ? { id: name, name } : undefined)
  })

  const portrait = computed(() => resolveCharacterAvatar(
    curCharacter.value,
    typeof $adv.store.current?.data?.status === 'string' ? $adv.store.current.data.status : undefined,
  ))

  function avatarUrl(avatar: string | undefined) {
    if (avatar && $adv.config.value.cdn.enable && !/^(?:https?:|blob:|data:)/u.test(avatar))
      return `${$adv.config.value.cdn.prefix || ''}${avatar}`
    return avatar
  }
  const characterAvatar = computed(() => avatarUrl(portrait.value.src))
  const characterAvatarState = computed(() => portrait.value.status)
  const characterDefaultAvatar = computed(() => {
    const legacyAvatar = curCharacter.value && 'avatar' in curCharacter.value ? curCharacter.value.avatar : undefined
    return avatarUrl(legacyAvatar || resolveCharacterAvatar(curCharacter.value).src)
  })

  const fontSizeClass = computed(() => `text-${settings.storage.text.curFontSize}`)
  const showNextCursor = computed(() => printed.value && !!curDialog.value
    && $adv.store.state.status === 'playing'
    && !$adv.$auto.enabled.value && !$adv.$auto.skipEnabled.value)

  return {
    animation,
    characterAvatar,
    characterAvatarState,
    characterDefaultAvatar,
    curCharacter,
    curDialog,
    fontSizeClass,
    next,
    printed,
    showNextCursor,
  }
}
