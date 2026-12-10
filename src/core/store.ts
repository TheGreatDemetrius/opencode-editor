import { transition, type DocumentEvent, type DocumentState } from "./document"

/** Identifies a file across sessions: one document, and one draft, per server, workspace and path. */
export function documentKey(server: string, workspace: string, path: string): string {
  return JSON.stringify([server, workspace, path])
}

export type DocumentListener = (key: string, state: DocumentState | undefined) => void

/** Every open document, by key. The single place document state lives. */
export class DocumentStore {
  readonly #documents = new Map<string, DocumentState>()
  readonly #listeners = new Set<DocumentListener>()

  get(key: string): DocumentState | undefined {
    return this.#documents.get(key)
  }

  keys(): string[] {
    return [...this.#documents.keys()]
  }

  /**
   * Applies an event and returns the new state. A document is created by `load`; other events for an unknown key
   * are ignored. Listeners hear only real changes.
   */
  dispatch(key: string, event: DocumentEvent): DocumentState | undefined {
    const current = this.#documents.get(key)
    if (!current && event.type !== "load") return undefined

    const next = transition(current ?? { status: "loading" }, event)
    if (next === current) return current

    this.#documents.set(key, next)
    this.#notify(key, next)
    return next
  }

  /** Forgets a document. Saving its draft first is up to the caller. */
  delete(key: string): void {
    if (this.#documents.delete(key)) this.#notify(key, undefined)
  }

  subscribe(listener: DocumentListener): () => void {
    this.#listeners.add(listener)
    return () => void this.#listeners.delete(listener)
  }

  #notify(key: string, state: DocumentState | undefined) {
    for (const listener of [...this.#listeners]) listener(key, state)
  }
}
