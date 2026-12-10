import { createSignal, type Signal } from "solid-js"
import { editorText, isModified, type DocumentState } from "../core/document"
import { Sequentializer } from "../core/sequentializer"
import { DocumentStore } from "../core/store"
import { encodeFile } from "../core/text"
import type { Drafts } from "./drafts"
import type { FileAccess, FileTarget } from "./files"

/** The answer to a conflict on save; undefined when it is dismissed, which cancels the save. */
export type ConflictChoice = "overwrite" | "revert" | undefined

/**
 * Opens, saves and reverts documents: the document store, with the reads and writes that drive it, and the drafts
 * kept between restarts. Its `state` is reactive, for the interface.
 */
export class Documents {
  readonly #store = new DocumentStore()
  readonly #files: FileAccess
  readonly #drafts: Drafts
  /** Where each document's file is, for reading and writing it. */
  readonly #targets = new Map<string, FileTarget>()
  /** Documents the user chose to open although they are large. */
  readonly #large = new Set<string>()
  /** The writes of each document, one at a time, with at most one waiting. */
  readonly #writes = new Map<string, Sequentializer>()
  readonly #signals = new Map<string, Signal<DocumentState | undefined>>()

  readonly #revertFailed: (target: FileTarget, message: string) => void

  constructor(files: FileAccess, drafts: Drafts, revertFailed: (target: FileTarget, message: string) => void) {
    this.#revertFailed = revertFailed
    this.#files = files
    this.#drafts = drafts
    this.#store.subscribe((key, state) => {
      this.#drafts.changed(key, state, this.#targets.get(key))
      this.#signals.get(key)?.[1](() => state)
    })
  }

  /** The document of a file of a workspace; undefined for a path outside the workspace. */
  locate(server: string, root: string, path: string): FileTarget | undefined {
    const ref = this.#store.locate(server, root, path)
    return ref && { key: ref.key, server, root, path: ref.path }
  }

  /** A document's state. Reactive. */
  state(key: string): DocumentState | undefined {
    let signal = this.#signals.get(key)
    if (!signal) {
      signal = createSignal(this.#store.get(key), { equals: false })
      this.#signals.set(key, signal)
    }
    return signal[0]()
  }

  /** A document's state, without following it. */
  current(key: string): DocumentState | undefined {
    return this.#store.get(key)
  }

  /** A document's file, for reading and writing it; undefined once the document is forgotten. */
  target(key: string): FileTarget | undefined {
    return this.#targets.get(key)
  }

  /** Loads a document unless it is open already, with its draft kept from before a restart, if any. */
  open(target: FileTarget): void {
    if (!this.#store.get(target.key)) void this.#load(target)
  }

  /** Opens a document that waits because it is large. */
  openLarge(key: string): void {
    const target = this.#targets.get(key)
    if (!target) return
    this.#large.add(key)
    void this.#load(target)
  }

  /** Reads a document again after reading it failed. */
  retry(key: string): void {
    const target = this.#targets.get(key)
    if (target && this.#store.get(key)?.status === "error") void this.#load(target)
  }

  /**
   * Applies a change of the editor text made in a session (its key); `undone` when undo or redo brought it back to
   * the saved version.
   */
  edit(key: string, text: string, undone: boolean, session: string): DocumentState | undefined {
    this.#drafts.edited(key, session)
    return this.#store.dispatch(key, { type: "edit", text, undone })
  }

  /**
   * Writes a document's unsaved changes. The file is read first: when it changed since editing started, `ask` says
   * whether to overwrite it or to take it in place of the changes. A save asked for while another runs waits for it,
   * and only the last such save waits, as in VS Code.
   */
  async save(key: string, ask: (target: FileTarget) => Promise<ConflictChoice>): Promise<void> {
    const target = this.#targets.get(key)
    const state = this.#store.get(key)
    if (!target || !state || !isModified(state)) return

    await this.#queue(key).run(async () => {
      // An earlier save may have written the text meanwhile: then there is nothing left to save.
      const current = this.#store.get(key)
      if (current && isModified(current)) await this.#save(target, ask)
    })
  }

  /**
   * Reads a file again after it changed on disk, without asking. A document without edits follows the file; edits
   * stay, over the file now on disk, and a missing file leaves its last text.
   */
  async refresh(target: FileTarget): Promise<void> {
    const state = this.#store.get(target.key)
    // A save reads the disk itself before writing, and a load applies its own result.
    if (!state || state.status === "loading" || state.status === "saving") return

    const read = this.#store.startRead(target.key)
    if (read === undefined) return
    const event = await this.#files.read(target, this.#large.has(target.key))
    // A failed read changes nothing: the next change on disk reads again.
    if (event.type !== "loaded") return

    this.#store.resolve(target.key, read, { type: "diskChanged", file: event.file })
  }

  /**
   * Reads a document again and drops its unsaved changes. `confirm` asks first when there are any. They stay until
   * the file is read, so a failed read loses nothing.
   */
  async revert(key: string, confirm: () => Promise<boolean>): Promise<void> {
    const target = this.#targets.get(key)
    const state = this.#store.get(key)
    // A save under way decides about the disk itself, and a waiting one would write after the read: another read
    // would drop the save's check.
    if (!target || !state || this.#writes.get(key)?.busy()) return
    if (isModified(state) && !(await confirm())) return

    const current = this.#store.get(key)
    const read = this.#store.startRead(key)
    if (!current || read === undefined) return

    const text = editorText(current)
    const event = await this.#files.read(target, this.#large.has(key))
    if (event.type === "failed") this.#revertFailed(target, event.message)
    if (event.type !== "loaded" && event.type !== "tooLarge") return

    const file = event.type === "loaded" ? event.file : "large"
    const reverted = this.#store.resolve(key, read, { type: "reverted", file, text })
    // A large document keeps its stored draft otherwise, as one that is not read yet does.
    if (reverted?.status === "large") this.#drafts.discard(key)
  }

  /**
   * Forgets a document no tab shows any more. Unsaved changes stay in memory, so the file opens with them again; they
   * are stored too, for after a restart.
   */
  release(key: string): void {
    const state = this.#store.get(key)
    if (state && isModified(state)) return

    this.#store.delete(key)
    this.#targets.delete(key)
    this.#large.delete(key)
    this.#writes.delete(key)
  }

  /** Listens to every change of a document, and to its removal (undefined). */
  subscribe(listener: (key: string, state: DocumentState | undefined) => void): () => void {
    return this.#store.subscribe(listener)
  }

  /** The write queue of a document, which runs its writes one at a time. */
  #queue(key: string): Sequentializer {
    let queue = this.#writes.get(key)
    if (!queue) {
      queue = new Sequentializer()
      this.#writes.set(key, queue)
    }
    return queue
  }

  async #save(target: FileTarget, ask: (target: FileTarget) => Promise<ConflictChoice>) {
    const { key } = target
    const read = this.#store.startRead(key)
    if (read === undefined) return

    // Read whole whatever its size: it is compared by its bytes.
    const event = await this.#files.read(target, true)
    if (event.type !== "loaded") {
      const message = event.type === "failed" ? event.message : this.#files.message(undefined)
      if (this.#startWrite(target)) this.#store.dispatch(key, { type: "saveFailed", message })
      return
    }
    this.#store.resolve(key, read, { type: "diskChanged", file: event.file })

    if (this.#store.get(key)?.status === "diverged") {
      const choice = await ask(target)
      if (choice === "revert") this.#store.dispatch(key, { type: "discard" })
      if (choice !== "overwrite") return
    }

    const writing = this.#startWrite(target)
    if (!writing) return

    const { text, bom, eol } = writing
    try {
      await this.#files.write(target, encodeFile(text, bom, eol))
      this.#store.dispatch(key, { type: "saved" })
    } catch (error) {
      this.#store.dispatch(key, { type: "saveFailed", message: this.#files.message(error) })
    }
  }

  /** Marks a document as being written and returns what to write; undefined when it has no unsaved changes. */
  #startWrite(target: FileTarget) {
    const state = this.#store.dispatch(target.key, { type: "save", eol: this.#files.lineEnding(target) })
    return state?.status === "saving" ? state.writing : undefined
  }

  /** Reads a document to open it, with its stored draft. */
  async #load(target: FileTarget) {
    this.#targets.set(target.key, target)
    const read = this.#store.load(target)
    if (read === undefined) return

    const event = await this.#files.read(target, this.#large.has(target.key))
    // Taken once the file is read: a draft stored meanwhile is newer.
    const draft = event.type === "loaded" ? this.#drafts.take(target.key) : undefined
    this.#store.resolve(target.key, read, draft && event.type === "loaded" ? { ...event, draft } : event)
  }
}
