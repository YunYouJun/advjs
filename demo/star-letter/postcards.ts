import type { JsonObject, RuntimeProgram } from '@advjs/runtime'
import type { Stop } from './journey'

export const postTitles: Record<Stop, string> = {
  tram: '第六张交班单',
  romance: '借一扇窗',
  book: '第七颗瓜子',
  life: '十秒钟的合影',
  fantasy: '河底的地名',
  scifi: '三秒钟的空白',
  letter: '云乐坊的蓝色校样',
}
export const replyKeys = ['signed', 'opened', 'sprouted', 'together', 'near', 'spoke'] as const

/** During a postcard, reading holds the finished station's memory (false is a valid memory). */
export interface Post {
  replies: Partial<Record<typeof replyKeys[number], boolean>>
  reading?: boolean
}

export function canReadPost(stop: Stop, post?: Post) {
  return post?.reading === undefined && (stop !== 'letter' || replyKeys.every(key => typeof post?.replies[key] === 'boolean'))
}

export function postVariables(reading: boolean, post?: Post): JsonObject {
  return { memory: reading, ...Object.fromEntries(replyKeys.map(key => [key, post?.replies[key] === true])) }
}

export function finishPost(index: number, post: Post | undefined, reply: unknown): Post | undefined {
  if (post?.reading === undefined)
    return post
  if (!replyKeys[index] || typeof reply !== 'boolean')
    throw new Error('Missing postcard reply')
  return { replies: { ...post.replies, [replyKeys[index]]: reply } }
}

export async function loadPost(stop: Stop): Promise<RuntimeProgram> {
  return (await import(`./postcards/${stop}.json`)).default
}
