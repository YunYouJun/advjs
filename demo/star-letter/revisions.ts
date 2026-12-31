// A Web Lock serializes writers, but a second process may still have a stale
// localStorage header after the handoff. Reserve each revision exactly once
// in a read/write transaction. The actual ticket stays in the client adapter.
type Reservation = 'reserved' | 'conflict' | 'unavailable'

export async function reserveRevision(id: string, previous: number | undefined, next: number): Promise<Reservation> {
  return new Promise<Reservation>((resolve) => {
    let finished = false
    let db: IDBDatabase | undefined
    let transaction: IDBTransaction | undefined
    const timeout = setTimeout(() => {
      try {
        transaction?.abort()
      }
      catch {
        // A committed reservation is safe even if we have already chosen a new slot.
      }
      finish('unavailable')
    }, 2000)

    function finish(result: Reservation) {
      finished = true
      clearTimeout(timeout)
      db?.close()
      resolve(result)
    }

    try {
      const request = indexedDB.open('advjs:star-letter:revisions', 1)
      request.onblocked = request.onerror = () => finish('unavailable')
      request.onupgradeneeded = () => request.result.createObjectStore('slots')
      request.onsuccess = () => {
        db = request.result
        if (finished) {
          db.close()
          return
        }
        try {
          const tx = db.transaction('slots', 'readwrite')
          transaction = tx
          const slots = tx.objectStore('slots')
          let result: Reservation = 'unavailable'
          tx.onabort = () => finish('unavailable')
          tx.oncomplete = () => finish(result)
          const read = slots.get(id)
          read.onsuccess = () => {
            // A ticket written without this registry can only be edited by its creator.
            if (read.result === previous) {
              slots.put(next, id)
              result = 'reserved'
            }
            else if (read.result !== undefined) {
              result = 'conflict'
            }
          }
        }
        catch {
          finish('unavailable')
        }
      }
    }
    catch {
      finish('unavailable')
    }
  })
}
