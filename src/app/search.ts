import type { Context, MountedSession } from "@opencode/plugin/gui"
import { createSignal, type Signal } from "solid-js"
import {
  fileSearchView,
  INITIAL_FILE_SEARCH_STATE,
  transitionFileSearch,
  type FileSearchEffect,
  type FileSearchEvent,
  type FileSearchState,
  type FileSearchView,
} from "../core/file-search"
import { workspacePath } from "../core/paths"

/** How many matches the server returns, as the app's own file browser asks. */
const SEARCH_LIMIT = 200

type SearchRequest = { readonly controller: AbortController; readonly timer: ReturnType<typeof setTimeout> }

/** A session's filter text, its search state, and the requests in flight for it. */
class SessionSearch {
  readonly query: Signal<string> = createSignal("")
  readonly state: Signal<FileSearchState> = createSignal(INITIAL_FILE_SEARCH_STATE, { equals: false })
  readonly requests = new Map<number, SearchRequest>()

  dispose() {
    for (const request of this.requests.values()) {
      clearTimeout(request.timer)
      request.controller.abort()
    }
    this.requests.clear()
  }
}

/**
 * The tree's filter: each session keeps its own text, and typing asks the session's server for workspace files. The
 * search state is pure (`src/core/file-search.ts`); this class runs its effects as requests.
 */
export class FileSearch {
  readonly #ctx: Context
  readonly #sessions = new Map<string, SessionSearch>()

  constructor(ctx: Context) {
    this.#ctx = ctx
  }

  /** A session's filter text. Reactive. */
  query(session: MountedSession): string {
    return this.#session(session).query[0]()
  }

  /** What the tree shows under its filter field. Reactive. */
  view(session: MountedSession): FileSearchView {
    return fileSearchView(this.#session(session).state[0]())
  }

  /** Changes a session's filter text, starting or ending its search. */
  setQuery(session: MountedSession, value: string): void {
    const search = this.#session(session)
    if (search.query[0]() === value) return
    search.query[1](value)
    this.#context(session)
  }

  /** Searches again after a failure. */
  retry(session: MountedSession): void {
    this.#dispatch(session, { type: "retry" })
  }

  /** Re-reads the session's server and workspace, such as after the server reconnects. */
  sync(session: MountedSession): void {
    this.#context(session)
  }

  /** Ends every request and timer, as the plugin goes away. */
  dispose(): void {
    for (const search of this.#sessions.values()) search.dispose()
    this.#sessions.clear()
  }

  #session(session: MountedSession): SessionSearch {
    let search = this.#sessions.get(session.key)
    if (!search) {
      search = new SessionSearch()
      this.#sessions.set(session.key, search)
    }
    return search
  }

  #context(session: MountedSession): void {
    const search = this.#session(session)
    this.#dispatch(session, {
      type: "context.changed",
      context: {
        scope: { serverID: session.server.id, root: session.directory },
        connected: session.server.connected,
        query: search.query[0]().trim(),
      },
    })
  }

  #dispatch(session: MountedSession, event: FileSearchEvent): void {
    const search = this.#session(session)
    const next = transitionFileSearch(search.state[0](), event)
    search.state[1](next.state)
    for (const effect of next.effects) this.#run(session, search, effect)
  }

  #run(session: MountedSession, search: SessionSearch, effect: FileSearchEffect): void {
    if (effect.type === "abort") {
      const request = search.requests.get(effect.attempt)
      search.requests.delete(effect.attempt)
      clearTimeout(request?.timer)
      request?.controller.abort()
      return
    }

    const attempt = effect.attempt
    // The listed ref follows a restarted or re-authenticated server; the session's own ref is the fallback.
    const server = this.#ctx.servers.get(effect.scope.serverID) ?? session.server

    const request: SearchRequest = {
      controller: new AbortController(),
      timer: setTimeout(() => this.#dispatch(session, { type: "search.timed-out", attempt }), effect.timeoutMs),
    }
    search.requests.set(attempt, request)
    const settle = () => {
      clearTimeout(request.timer)
      return search.requests.delete(attempt)
    }

    // The server reads the workspace it was asked about; the machine keeps only the answer of its current attempt.
    void server.client.file
      .find(
        { location: { directory: effect.scope.root }, query: effect.query, type: "file", limit: SEARCH_LIMIT },
        { signal: AbortSignal.any([this.#ctx.signal, request.controller.signal]) },
      )
      .then(
        (result) => {
          if (!settle()) return
          this.#dispatch(session, {
            type: "search.succeeded",
            attempt,
            files: result.data.flatMap((entry) => {
              const path = workspacePath(effect.scope.root, entry.path)
              return path === undefined ? [] : [path]
            }),
          })
        },
        (cause: unknown) => {
          if (!settle()) return
          this.#dispatch(session, { type: "search.failed", attempt, message: this.#message(cause) })
        },
      )
  }

  /** A failure as people read it, as `FileAccess` shows it. */
  #message(error: unknown): string {
    if (error instanceof Error && error.message) return error.message
    if (typeof error === "object" && error !== null && "message" in error && typeof error.message === "string") {
      return error.message
    }
    return this.#ctx.t("error.unknown")
  }
}
