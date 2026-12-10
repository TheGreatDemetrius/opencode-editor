import { transition, type DocumentEvent, type DocumentState } from "./document"
import { fileKey, workspacePath } from "./paths"

/** One file of one workspace on one server. */
export type DocumentRef = {
  /** The same for every spelling of the file's path. */
  key: string
  /** The path relative to the workspace, spelled as when the document was first located. */
  path: string
}

/**
 * The key of a file: one document, and one draft, per server, workspace and file, however its path is spelled.
 * Undefined when the path is outside the workspace.
 */
export function documentKey(server: string, root: string, path: string): string | undefined {
  const key = fileKey(root, path)
  return key === undefined ? undefined : JSON.stringify([server, key.workspace, key.file])
}

/** An event that carries the result of a read from disk. */
export type ReadEvent = Extract<DocumentEvent, { type: "loaded" | "tooLarge" | "failed" | "diskChanged" | "reverted" }>

export type DocumentListener = (key: string, state: DocumentState | undefined) => void

type Reads = {
  /** The last read started. */
  started: number
  /** The read the document is loading from. */
  loading: number
  /** Reads up to this one are older than what the document holds. */
  applied: number
}

/**
 * Every open document, by key. The single place document state lives.
 *
 * Reads finish out of order, so each read gets a number when it starts, and a result is dropped once the
 * document holds something newer: a later read, a later **Revert**, or a completed save.
 */
export class DocumentStore {
  readonly #documents = new Map<string, DocumentState>()
  readonly #paths = new Map<string, string>()
  readonly #reads = new Map<string, Reads>()
  readonly #listeners = new Set<DocumentListener>()

  /**
   * Finds the document for a path. While the document exists, every spelling of the path gives the spelling it was
   * loaded with; nothing is kept for a path that is not loaded.
   */
  locate(server: string, root: string, path: string): DocumentRef | undefined {
    const key = documentKey(server, root, path)
    const relative = workspacePath(root, path)
    if (key === undefined || relative === undefined) return undefined

    return { key, path: this.#paths.get(key) ?? relative }
  }

  get(key: string): DocumentState | undefined {
    return this.#documents.get(key)
  }

  keys(): string[] {
    return [...this.#documents.keys()]
  }

  /**
   * Starts loading a document found by `locate`, creating it if needed.
   * Returns the read number to pass to `resolve` with the result; results of earlier loads are dropped from now on.
   * Undefined while the document is being written: a read could see the file as before the write, so load again
   * once the write ends, as VS Code does.
   */
  load({ key, path }: DocumentRef): number | undefined {
    if (this.#documents.get(key)?.status === "saving") return undefined

    if (!this.#paths.has(key)) this.#paths.set(key, path)
    const reads = this.#reads.get(key) ?? { started: 0, loading: 0, applied: 0 }
    this.#reads.set(key, reads)
    reads.loading = ++reads.started
    this.#apply(key, { type: "load" })
    return reads.loading
  }

  /**
   * Numbers a read of an open document, such as one for **Revert** or after a change on disk, before it starts. Undefined for a
   * document that does not exist: there is nothing to apply the result to.
   */
  startRead(key: string): number | undefined {
    const reads = this.#reads.get(key)
    if (!reads || !this.#documents.has(key)) return undefined
    return ++reads.started
  }

  /**
   * Applies the result of a read numbered by `load` or `startRead`. A load result applies only to the latest load;
   * a revert or a change on disk only if no later read was applied, so an older content never replaces a newer one.
   */
  resolve(key: string, read: number, event: ReadEvent): DocumentState | undefined {
    const reads = this.#reads.get(key)
    const state = this.#documents.get(key)
    if (!reads || !state || read <= reads.applied) return state

    if (state.status === "loading") {
      if (event.type === "diskChanged" || event.type === "reverted" || read !== reads.loading) return state
    } else if (event.type !== "diskChanged" && event.type !== "reverted") {
      return state
    }

    reads.applied = read
    return this.#apply(key, event)
  }

  /**
   * Applies an event from the editor or a write. A completed save drops reads started before it: they may have
   * seen the file as it was before the write.
   */
  dispatch(key: string, event: Exclude<DocumentEvent, ReadEvent | { type: "load" }>): DocumentState | undefined {
    const saving = this.#documents.get(key)?.status === "saving"
    const state = this.#apply(key, event)
    const reads = this.#reads.get(key)
    if (event.type === "saved" && saving && reads) reads.applied = reads.started

    return state
  }

  /** Forgets a document. Saving its draft first is up to the caller. */
  delete(key: string): void {
    this.#paths.delete(key)
    this.#reads.delete(key)
    if (this.#documents.delete(key)) this.#notify(key, undefined)
  }

  subscribe(listener: DocumentListener): () => void {
    this.#listeners.add(listener)
    return () => void this.#listeners.delete(listener)
  }

  #apply(key: string, event: DocumentEvent): DocumentState | undefined {
    const current = this.#documents.get(key)
    if (!current && event.type !== "load") return undefined

    const next = transition(current ?? { status: "loading" }, event)
    if (next === current) return current

    this.#documents.set(key, next)
    this.#notify(key, next)
    return next
  }

  #notify(key: string, state: DocumentState | undefined) {
    for (const listener of [...this.#listeners]) listener(key, state)
  }
}
