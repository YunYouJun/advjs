import type { RuntimeSnapshot } from '@advjs/runtime'
import type { Stop } from './journey'
import type { Post } from './postcards'
import { flags, stops } from './journey'
import { postVariables, replyKeys } from './postcards'

export const legacyKey = 'advjs:star-letter:1'
export const activeKey = 'advjs:star-letter:active'

export function hasTicket() {
  try {
    return localStorage.getItem(activeKey) !== null || localStorage.getItem(legacyKey) !== null
  }
  catch {
    return false
  }
}

// v1 stored the completed stations by position. Never reinterpret it using a new itinerary.
const oldStops = ['tram', 'romance', 'book', 'life', 'fantasy', 'scifi', 'letter'] as const
const oldFlags = ['bookshop', 'promised', 'echo', 'map', 'rope', 'aligned'] as const

export interface Ticket {
  version: 2
  stop: Stop
  memories: Partial<Record<typeof flags[number], boolean>>
  snapshot: RuntimeSnapshot
  post?: Post
}

export function ticketFor(path: boolean[], snapshot: RuntimeSnapshot, post?: Post): Ticket {
  return {
    version: 2,
    stop: stops[path.length],
    memories: Object.fromEntries(path.map((value, i) => [flags[i], value])),
    snapshot,
    ...(post ? { post } : {}),
  }
}

export function parseTicket(raw: string): Ticket {
  const value = JSON.parse(raw)
  const invalid = () => new Error('车票格式不正确')
  if (!value?.snapshot?.program || !value.snapshot.state)
    throw invalid()
  if (value.version === 1) {
    if (value.post !== undefined)
      throw invalid()
    const path = value.memories
    if (!Array.isArray(path) || path.length >= oldStops.length || path.some(item => typeof item !== 'boolean'))
      throw invalid()
    value.stop = oldStops[path.length]
    value.memories = Object.fromEntries(path.map((v, i) => [oldFlags[i], v]))
  }
  else if (value.version !== 2) {
    throw invalid()
  }
  const { stop, memories, snapshot } = value
  const count = stops.indexOf(stop)
  if (count < 0 || !memories || typeof memories !== 'object' || Array.isArray(memories)
    || Object.keys(memories).length !== count || flags.slice(0, count).some(key => typeof memories[key] !== 'boolean')) {
    throw invalid()
  }
  const { post } = value
  if (post !== undefined) {
    const { replies, reading } = post ?? {}
    const allowed = new Set<string>(replyKeys.slice(0, count))
    if (!replies || typeof replies !== 'object' || Array.isArray(replies)
      || Object.keys(post).some(key => !['replies', 'reading'].includes(key))
      || Object.entries(replies).some(([key, value]) => !allowed.has(key) || typeof value !== 'boolean')
      || (reading !== undefined && (typeof reading !== 'boolean' || snapshot.state.variables?.memory !== reading
        || (stop === 'letter' && Object.keys(replies).length !== replyKeys.length)))) {
      throw invalid()
    }
  }
  // A location and its narrative context are one ticket. Do not combine the
  // body of one revision with another revision's cross-station memories.
  const variables = snapshot.state.variables
  if (post?.reading !== undefined) {
    const expected = postVariables(post.reading, post)
    if (replyKeys.some(key => variables?.[key] !== expected[key]))
      throw invalid()
  }
  else if (stop === 'letter' && flags.some(key => variables?.[key] !== memories[key])) {
    throw invalid()
  }
  return { version: 2, stop, memories, snapshot, ...(post ? { post } : {}) }
}

export function ticketPath(ticket: Ticket) {
  return flags.slice(0, stops.indexOf(ticket.stop)).map(key => ticket.memories[key]!)
}
