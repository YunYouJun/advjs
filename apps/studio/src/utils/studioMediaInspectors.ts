/** Real decoded image metadata; filenames and caller-provided MIME types are not evidence. */
export interface StudioImageMetadata {
  sha256: string
  bytes: number
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp'
  width: number
  height: number
}

/** Decode through the browser's image implementation and release its temporary URL. */
export async function decodeStudioImage(blob: Blob): Promise<{ width: number, height: number }> {
  const url = URL.createObjectURL(blob)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    return { width: image.naturalWidth, height: image.naturalHeight }
  }
  finally {
    URL.revokeObjectURL(url)
  }
}

/** Hash actual bytes and require a successful raster decode before creating an import candidate. */
export async function inspectStudioImage(blob: Blob, decode = decodeStudioImage): Promise<{ image: StudioImageMetadata, data: ArrayBuffer }> {
  if (!blob.size || blob.size > 20 * 1024 * 1024)
    throw new Error('CREATIVE_IMAGE_SIZE')
  const data = await blob.arrayBuffer()
  const bytes = new Uint8Array(data)
  const signature = Array.from(bytes.slice(0, 12))
  const mimeType = signature.slice(0, 8).join(',') === '137,80,78,71,13,10,26,10'
    ? 'image/png'
    : signature.slice(0, 3).join(',') === '255,216,255'
      ? 'image/jpeg'
      : String.fromCharCode(...signature.slice(0, 4)) === 'RIFF' && String.fromCharCode(...signature.slice(8, 12)) === 'WEBP'
        ? 'image/webp'
        : undefined
  if (!mimeType)
    throw new Error('CREATIVE_IMAGE_FORMAT')
  const { width, height } = await decode(new Blob([data], { type: mimeType }))
  if (![width, height].every(value => Number.isSafeInteger(value) && value > 0 && value <= 16384) || width * height > 64000000)
    throw new Error('CREATIVE_IMAGE_DIMENSIONS')
  const digest = await crypto.subtle.digest('SHA-256', data)
  const sha256 = Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, '0')).join('')
  return { image: { sha256, bytes: data.byteLength, mimeType, width, height }, data }
}

/** Decode actual WAV samples locally. Decoding does not start playback or send audio anywhere. */
export async function inspectStudioVoice(file: File): Promise<{ data: ArrayBuffer, sha256: string, duration: number, sampleRate: number }> {
  if (!file.size || file.size > 32 * 1024 * 1024)
    throw new Error('CREATIVE_VOICE_FILE_INVALID')
  const data = await file.arrayBuffer()
  const header = new TextDecoder('ascii').decode(data.slice(0, 12))
  if (!header.startsWith('RIFF') || header.slice(8) !== 'WAVE')
    throw new Error('CREATIVE_VOICE_FILE_INVALID')
  const view = new DataView(data)
  let sampleRate = 0
  for (let offset = 12; offset + 8 <= data.byteLength;) {
    const size = view.getUint32(offset + 4, true)
    if (offset + 8 + size > data.byteLength)
      throw new Error('CREATIVE_VOICE_FILE_INVALID')
    if (new TextDecoder('ascii').decode(data.slice(offset, offset + 4)) === 'fmt ' && size >= 16) {
      sampleRate = view.getUint32(offset + 12, true)
      if (![1, 2].includes(view.getUint16(offset + 10, true)))
        throw new Error('CREATIVE_VOICE_FILE_INVALID')
    }
    offset += 8 + size + size % 2
  }
  if (sampleRate < 8000 || sampleRate > 192000)
    throw new Error('CREATIVE_VOICE_FILE_INVALID')
  const context = new AudioContext({ sampleRate })
  try {
    const decoded = await context.decodeAudioData(data.slice(0))
    if (!(decoded.duration > 0 && decoded.duration <= 120) || decoded.numberOfChannels > 2 || decoded.length * decoded.numberOfChannels > 24000000)
      throw new Error('CREATIVE_VOICE_FILE_INVALID')
    const sha256 = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)), value => value.toString(16).padStart(2, '0')).join('')
    return { data, sha256, duration: decoded.duration, sampleRate: decoded.sampleRate }
  }
  finally {
    await context.close()
  }
}
