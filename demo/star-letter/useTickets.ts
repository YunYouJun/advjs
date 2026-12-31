import type { Ticket } from './ticket'
import type { createWallet, Slot, Stamp } from './wallet'
import { shallowRef } from 'vue'
import { hasTicket } from './ticket'

type Wallet = ReturnType<typeof createWallet>

export function useTickets() {
  const saved = shallowRef(hasTicket())
  const warning = shallowRef('')
  const branch = shallowRef<Stamp>()
  const unsaved = shallowRef<Ticket>()
  const slots = shallowRef<Slot[]>([])
  const canRetry = shallowRef(false)
  let cursor: Stamp | undefined
  // A failed first save must not turn "keep the old ticket" into an overwrite.
  let newSlot: { expected?: Stamp } | undefined
  let wallet: Wallet | undefined
  async function open() {
    if (!wallet) {
      const { createWallet } = await import('./wallet')
      wallet ??= createWallet(localStorage, navigator.locks)
    }
    return wallet
  }

  async function list() {
    try {
      slots.value = await (await open()).list()
    }
    catch {
      warning.value = '无法读取本地车票，请检查浏览器的存储设置。'
    }
  }

  async function read(id?: string) {
    return (await open()).read(id)
  }

  async function exportFile(id: string) {
    return (await open()).exportFile(id)
  }

  function beginSlot(expected?: Stamp) {
    cursor = undefined
    newSlot = { expected }
  }

  function accept(stamp: Stamp) {
    canRetry.value = false
    newSlot = undefined
    cursor = stamp
    saved.value = true
    warning.value = ''
    branch.value = undefined
    unsaved.value = undefined
  }

  async function save(ticket: Ticket, options?: { fork: true, expected?: Stamp }) {
    try {
      const store = await open()
      const fresh = options ?? newSlot
      const result = await store.commit(fresh ? fresh.expected : cursor, ticket, !!fresh)
      accept(result.stamp)
      if (result.conflict)
        branch.value = result.stamp
      return true
    }
    catch {
      // An import/upgrade is still on its confirmation screen. It must revalidate
      // the source before trying again. Normal play can retry the exact snapshot.
      canRetry.value = !options
      unsaved.value = ticket
      warning.value = '无法写入本地存档，原档已保留。请释放空间后重试或导出车票。'
      return false
    }
  }

  async function retry() {
    if (!canRetry.value || !unsaved.value)
      return false
    return save(unsaved.value)
  }

  async function activateBranch() {
    if (!branch.value)
      return false
    try {
      await (await open()).activate(branch.value)
      accept(branch.value)
      return true
    }
    catch {
      warning.value = '无法切换车票。两份进度已保留，请检查存储空间后重试。'
      return false
    }
  }

  return { beginSlot, canRetry, retry, saved, slots, branch, unsaved, warning, read, list, exportFile, save, accept, activateBranch, head: async () => (await open()).head() }
}
