import type { EditorState, StateEffect } from "@codemirror/state"
import type { ViewUpdate } from "@codemirror/view"
import type { DocumentStatus } from "../core/document"

/** What the editor keeps of a document while another one is on screen, until the app restarts. */
export type ViewEntry = {
  /** The editor state: text, selection and undo history. */
  state: EditorState
  /** The scroll position, restored when the document is shown again. */
  scroll?: StateEffect<unknown>
  /** The text last sent to or taken from the document store, so the editor tells its own edits from new text. */
  synced: string
  /** Edits made in the editor and not yet passed to the store: until they are, the store's text is older. */
  pending: number
  /** The document's status the editor last saw, to tell when a save starts and ends. */
  status: DocumentStatus
}

/**
 * The editor state of every document, kept across tab switches; dropped with the document. The one editor on screen
 * listens to updates of every state through `listen`: a state outlives the component that made it.
 */
export class ViewCache {
  readonly #entries = new Map<string, ViewEntry>()
  #listener: ((key: string, update: ViewUpdate) => void) | undefined
  #focus: (() => void) | undefined

  get(key: string): ViewEntry | undefined {
    return this.#entries.get(key)
  }

  set(key: string, entry: ViewEntry): void {
    this.#entries.set(key, entry)
  }

  delete(key: string): void {
    this.#entries.delete(key)
  }

  /** Passes an update of a document's state to the editor on screen. */
  update(key: string, update: ViewUpdate): void {
    this.#listener?.(key, update)
  }

  /** Called by the editor on screen; returns the cleanup. */
  listen(listener: (key: string, update: ViewUpdate) => void, focus: () => void): () => void {
    this.#listener = listener
    this.#focus = focus
    return () => {
      if (this.#listener === listener) this.#listener = undefined
      if (this.#focus === focus) this.#focus = undefined
    }
  }

  /** Moves keyboard focus into the editor on screen, if any. */
  focus(): boolean {
    if (!this.#focus) return false
    this.#focus()
    return true
  }
}
