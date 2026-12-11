import type { EditorState, StateEffect } from "@codemirror/state"
import type { ViewUpdate } from "@codemirror/view"
import type { DocumentStatus } from "../core/document"

/** Where to put the cursor once a document is on screen, such as the line of a link. */
export type RevealRequest = {
  /** 1-based. */
  line: number
  /** 1-based. */
  column?: number
  /** Moves keyboard focus into the editor; false when the agent opened the file. */
  focus?: boolean
  /** The tab that asked for the reveal; opaque to the cache. */
  tab?: string
}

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
  readonly #reveals = new Map<string, RevealRequest>()
  #listener: ((key: string, update: ViewUpdate) => void) | undefined
  #focus: (() => void) | undefined
  #revealListener: ((key: string, request: RevealRequest) => boolean) | undefined

  get(key: string): ViewEntry | undefined {
    return this.#entries.get(key)
  }

  set(key: string, entry: ViewEntry): void {
    this.#entries.set(key, entry)
  }

  delete(key: string): void {
    this.#entries.delete(key)
    this.#reveals.delete(key)
  }

  /**
   * Puts the cursor at a line of a document. When the document is on screen the editor applies it now; otherwise the
   * request waits until it is shown, so a link can open a file in another session and move there on the switch.
   */
  reveal(key: string, request: RevealRequest): void {
    if (this.#revealListener?.(key, request)) return
    this.#reveals.set(key, request)
  }

  /** Takes the waiting request of a document that is about to be shown. */
  take(key: string): RevealRequest | undefined {
    const request = this.#reveals.get(key)
    if (request !== undefined) this.#reveals.delete(key)
    return request
  }

  /**
   * Drops a waiting request: everything when `tab` is omitted, otherwise only that tab's request.
   */
  clearReveal(key: string, tab?: string): void {
    if (tab === undefined) {
      this.#reveals.delete(key)
      return
    }
    if (this.#reveals.get(key)?.tab === tab) this.#reveals.delete(key)
  }

  /** Called by the editor on screen; returns the cleanup. */
  listenReveal(listener: (key: string, request: RevealRequest) => boolean): () => void {
    this.#revealListener = listener
    return () => {
      if (this.#revealListener === listener) this.#revealListener = undefined
    }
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
