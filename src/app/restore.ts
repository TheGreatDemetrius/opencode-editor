import type { Context, SessionRef } from "@opencode/plugin/gui"
import { createEffect, createRoot, untrack } from "solid-js"
import { restoreSession, type SessionPlace, type StoredDraft } from "../core/drafts"

/**
 * After a restart, opens the tab of every file with a stored draft: in the session the file was last edited in, else
 * in the first open session of its workspace. Each draft's tab opens once, as soon as such a session is known; a
 * draft no open session can take waits for one.
 */
export function restoreTabs(
  ctx: Context,
  drafts: ReadonlyMap<string, StoredDraft>,
  open: (session: SessionRef, path: string) => void,
): void {
  const waiting = new Map(drafts)
  if (waiting.size === 0) return

  createRoot((dispose) => {
    ctx.signal.addEventListener("abort", dispose)
    createEffect(() => {
      if (!ctx.layout.ready()) return
      const sessions = ctx.sessions.list()
      const places: SessionPlace[] = sessions.map((session) => ({
        key: session.key,
        server: session.server.id,
        root: session.location?.directory,
      }))

      for (const [key, draft] of waiting) {
        const place = restoreSession(key, draft, places)
        if (place === undefined || place === "wait") continue
        const session = sessions.find((session) => session.key === place.key)
        if (!session) continue
        waiting.delete(key)
        untrack(() => open(session, draft.path))
      }
      if (waiting.size === 0) dispose()
    })
  })
}
