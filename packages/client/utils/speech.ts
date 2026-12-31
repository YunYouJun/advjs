/** Keep the device-local voice identifier out of exported story state. */
export function speak(text: string, lang: string, voiceURI?: string): void {
  if (typeof speechSynthesis === 'undefined' || typeof SpeechSynthesisUtterance === 'undefined')
    return
  const utterance = new SpeechSynthesisUtterance(text)
  utterance.lang = lang
  if (voiceURI)
    utterance.voice = speechSynthesis.getVoices().find(voice => voice.lang === lang && voice.voiceURI === voiceURI) ?? null
  speechSynthesis.speak(utterance)
}
