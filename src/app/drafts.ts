import type { DocumentState, SavedDraft } from "../core/document"
import {
  DRAFT_DELAY,
  DRAFTS_VERSION,
  draftOf,
  fits,
  readDrafts,
  type StoredDraft,
  type StoredDrafts,
} from "../core/drafts"
import type { FileTarget } from "./files"

/** The stored value, as the app's storage holds it: `Persisted` of the plugin API. */
export type DraftStorage = {
  readonly value: StoredDrafts
  update(mutate: (draft: StoredDrafts) => undefined): void
}

/**
 * Keeps each document's draft in the app's storage, so it survives a restart: written a second after the last
 * change, removed as soon as the document has no draft. A draft over the limit stays in memory only, and `warn` tells
 * the user once.
 */
export class Drafts {
  readonly #storage: DraftStorage
  readonly #warn: (target: FileTarget) => void
  /** Drafts waiting to be written, by document key. */
  readonly #pending = new Map<string, { entry: StoredDraft; timer: ReturnType<typeof setTimeout> }>()
  /** The session each document was last edited in. */
  readonly #sessions = new Map<string, string>()
  /** Documents whose draft did not fit, and that were told so. */
  readonly #warned = new Set<string>()

  constructor(storage: DraftStorage, warn: (target: FileTarget) => void) {
    this.#storage = storage
    this.#warn = warn
  }

  /** Every stored draft, by document key. */
  stored(): Map<string, StoredDraft> {
    return readDrafts(this.#storage.value)
  }

  /** The stored draft of a document, to open it with. */
  take(key: string): SavedDraft | undefined {
    const draft = this.stored().get(key)
    if (!draft) return undefined
    if (draft.session !== null && !this.#sessions.has(key)) this.#sessions.set(key, draft.session)
    return { text: draft.text, hash: draft.hash }
  }

  /** The document was edited in a session. */
  edited(key: string, session: string): void {
    this.#sessions.set(key, session)
  }

  /**
   * Follows a document's state: stores its draft after the delay, or removes it once there is none. A document that
   * is forgotten (undefined) had no draft in memory; a stored draft it never loaded, as when reading failed, stays.
   */
  changed(key: string, state: DocumentState | undefined, target: FileTarget | undefined): void {
    if (!state) {
      this.#cancel(key)
      return
    }
    const draft = draftOf(state)
    if (draft === undefined || !target) return
    if (draft === null) {
      this.discard(key)
      return
    }

    const entry: StoredDraft = {
      server: target.server,
      root: target.root,
      path: target.path,
      session: this.#sessions.get(key) ?? null,
      ...draft,
    }
    this.#cancel(key)
    const timer = setTimeout(() => this.#write(key), DRAFT_DELAY)
    this.#pending.set(key, { entry, timer })
  }

  /** Removes a document's draft at once: saved, reverted, undone, or the document is gone. */
  discard(key: string): void {
    this.#cancel(key)
    this.#warned.delete(key)
    if (key in this.#current()) this.#storage.update((value) => void delete value.drafts[key])
  }

  /** Writes every draft that waits, without waiting for the delay. */
  flush(): void {
    for (const key of [...this.#pending.keys()]) this.#write(key)
  }

  #write(key: string) {
    const pending = this.#pending.get(key)
    if (!pending) return
    this.#cancel(key)
    const { entry } = pending

    if (!fits(this.stored(), key, entry)) {
      // An older copy of the draft would come back after a restart in place of the newer text.
      if (key in this.#current()) this.#storage.update((value) => void delete value.drafts[key])
      if (!this.#warned.has(key)) {
        this.#warned.add(key)
        this.#warn({ key, server: entry.server, root: entry.root, path: entry.path })
      }
      return
    }

    this.#warned.delete(key)
    if (same(this.stored().get(key), entry)) return
    this.#storage.update((value) => {
      if (value.version !== DRAFTS_VERSION) {
        value.version = DRAFTS_VERSION
        value.drafts = {}
      }
      value.drafts[key] = entry
    })
  }

  #cancel(key: string) {
    const pending = this.#pending.get(key)
    if (pending) clearTimeout(pending.timer)
    this.#pending.delete(key)
  }

  /** The stored entries of the current version. */
  #current(): Record<string, unknown> {
    const value = this.#storage.value
    return value.version === DRAFTS_VERSION ? value.drafts : {}
  }
}

function same(a: StoredDraft | undefined, b: StoredDraft) {
  return (
    !!a &&
    a.text === b.text &&
    a.hash === b.hash &&
    a.session === b.session &&
    a.server === b.server &&
    a.root === b.root &&
    a.path === b.path
  )
}
