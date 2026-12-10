import type { Context } from "@opencode/plugin/gui"
import type { DocumentStatus } from "../core/document"
import { documentKey } from "../core/store"
import type { Documents } from "./documents"
import type { FileTarget } from "./files"

/** How long to wait before listening to a server again, after its event stream ends. */
const RETRY_DELAY = 2_000

/**
 * Watches the files of open documents on their servers, and reads a file again when it changes on disk. The watcher
 * asks the server to watch each file; a server forgets its watches when it restarts, so `server.connected` asks
 * again. Watches and the event stream end with the plugin.
 */
export class FileWatcher {
  readonly #ctx: Context
  readonly #documents: Documents
  /** The files to watch, by document key. */
  readonly #targets = new Map<string, FileTarget>()
  /** The last status seen of each document, to tell when a file becomes readable. */
  readonly #statuses = new Map<string, DocumentStatus>()
  /** The event listener of each server, while it has open documents. */
  readonly #listeners = new Map<string, AbortController>()
  readonly #stop: () => void

  constructor(ctx: Context, documents: Documents) {
    this.#ctx = ctx
    this.#documents = documents
    this.#stop = documents.subscribe((key, state) => (state ? this.#track(key, state.status) : this.#remove(key)))
    ctx.signal.addEventListener("abort", () => this.dispose())
  }

  dispose(): void {
    this.#stop()
    for (const listener of this.#listeners.values()) listener.abort()
    this.#listeners.clear()
    this.#targets.clear()
    this.#statuses.clear()
  }

  /** Follows a document's status, and starts watching its file once it is open. Called for every state change. */
  #track(key: string, status: DocumentStatus): void {
    const target = this.#documents.target(key)
    if (!target) return

    const previous = this.#statuses.get(key)
    this.#statuses.set(key, status)
    if (this.#targets.has(key)) {
      // The server cannot watch a file it cannot read: ask again once a missing or unreadable file is there.
      if (isWatchable(previous, status)) void this.#request(target, "watch")
      return
    }

    this.#targets.set(key, target)
    this.#listen(target.server)
    void this.#request(target, "watch")
  }

  /** Stops watching a document that was forgotten. */
  #remove(key: string): void {
    this.#statuses.delete(key)
    const target = this.#targets.get(key)
    if (!target) return

    this.#targets.delete(key)
    void this.#request(target, "unwatch")
    // No open document of the server is left to hear about.
    if (![...this.#targets.values()].some((other) => other.server === target.server)) {
      this.#listeners.get(target.server)?.abort()
      this.#listeners.delete(target.server)
    }
  }

  #listen(server: string): void {
    if (this.#listeners.has(server)) return
    const listener = new AbortController()
    this.#listeners.set(server, listener)
    void this.#receive(server, listener.signal)
  }

  /** Follows a server's file events until the plugin goes away, listening again when the stream ends. */
  async #receive(server: string, signal: AbortSignal): Promise<void> {
    while (!signal.aborted) {
      const ref = this.#ctx.servers.get(server)
      // The server may be listed later, as after the app starts.
      if (!ref) {
        await pause(RETRY_DELAY, signal)
        continue
      }
      try {
        for await (const event of ref.client.event.subscribe({
          types: ["filesystem.changed"],
          signal,
        })) {
          if (signal.aborted) return
          if (event.type === "server.connected") this.#rewatch(server)
          else if (event.type === "filesystem.changed") {
            this.#changed(server, event.location?.directory, event.data.file)
          }
        }
      } catch {
        // The connection ended, as when the server restarts: listen again while documents stay open.
      }
      if (!signal.aborted) await pause(RETRY_DELAY, signal)
    }
  }

  /** Asks the server to watch every open document's file again, as it forgot them when it restarted. */
  #rewatch(server: string): void {
    for (const target of this.#targets.values()) if (target.server === server) void this.#request(target, "watch")
  }

  /** Reads a document again after its file changed. The event names the file relative to its location, or absolute. */
  #changed(server: string, root: string | undefined, file: string): void {
    if (root === undefined) return
    const key = documentKey(server, root, file)
    const target = key === undefined ? undefined : this.#targets.get(key)
    if (target) void this.#documents.refresh(target)
  }

  /** Asks the server to watch a file, or to stop. The server may be unavailable or too old for watching. */
  async #request(target: FileTarget, kind: "watch" | "unwatch"): Promise<void> {
    const server = this.#ctx.servers.get(target.server)
    if (!server) return

    const input = { path: target.path, location: { directory: target.root } }
    try {
      if (kind === "watch") await server.client.experimental.file.watch(input)
      else await server.client.experimental.file.unwatch(input)
    } catch {
      // Editing works without watching; a restart of the server tries again.
    }
  }
}

/**
 * Whether a document that was open went from missing or unreadable to a state whose file can be watched, so the
 * server is asked again.
 */
function isWatchable(previous: DocumentStatus | undefined, status: DocumentStatus): boolean {
  if (previous !== "missing" && previous !== "error") return false
  return (
    status === "clean" || status === "modified" || status === "diverged" || status === "saving" || status === "readonly"
  )
}

/** Waits, unless the signal aborts first. */
function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve()
    const done = () => {
      clearTimeout(timer)
      signal.removeEventListener("abort", done)
      resolve()
    }
    const timer = setTimeout(done, ms)
    signal.addEventListener("abort", done, { once: true })
  })
}
