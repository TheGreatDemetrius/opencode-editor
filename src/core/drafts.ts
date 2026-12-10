import type { DocumentState, SavedDraft } from "./document"
import { documentKey } from "./store"

/**
 * Drafts kept between restarts, as VS Code keeps backups for hot exit: one per document, written a second after the
 * last edit, up to a limit for all of them together.
 */

/** The version of the stored format. Drafts of any other version are not read. */
export const DRAFTS_VERSION = 1

/** How much all stored drafts may take together, in bytes of their stored JSON. */
export const DRAFTS_LIMIT = 2 * 1024 * 1024

/** How long after the last edit a draft is stored. */
export const DRAFT_DELAY = 1000

/** The stored value: drafts by document key. Entries are checked when read, since anything may be stored. */
export type StoredDrafts = { version: number; drafts: Record<string, unknown> }

export const EMPTY_DRAFTS: StoredDrafts = { version: DRAFTS_VERSION, drafts: {} }

/** A draft as stored: where its file is, the session that last edited it, and the draft itself. */
export type StoredDraft = SavedDraft & {
  server: string
  /** The workspace folder. */
  root: string
  /** The path relative to the workspace, with `/`. */
  path: string
  /** The key of the session the file was last edited in; null when unknown. */
  session: string | null
}

/**
 * The drafts of a stored value, by document key. A value of another version gives none; an entry that is malformed,
 * or whose key is not the key of its file, is skipped.
 */
export function readDrafts(value: unknown): Map<string, StoredDraft> {
  const drafts = new Map<string, StoredDraft>()
  if (!isRecord(value) || value.version !== DRAFTS_VERSION || !isRecord(value.drafts)) return drafts

  for (const [key, entry] of Object.entries(value.drafts)) {
    const draft = readDraft(entry)
    if (draft && documentKey(draft.server, draft.root, draft.path) === key) drafts.set(key, draft)
  }
  return drafts
}

function readDraft(entry: unknown): StoredDraft | undefined {
  if (!isRecord(entry)) return undefined
  const { server, root, path, session, text, hash } = entry
  if (typeof server !== "string" || typeof root !== "string" || typeof path !== "string") return undefined
  if (typeof text !== "string" || (typeof hash !== "string" && hash !== null)) return undefined
  if (typeof session !== "string" && session !== null) return undefined
  return { server, root, path, session, text, hash }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/**
 * What to store of a document: its draft, with the fingerprint of the file editing started from; null when it has no
 * draft, so a stored one goes; undefined while that is not known yet (loading, or writing), so a stored one stays.
 */
export function draftOf(state: DocumentState): SavedDraft | null | undefined {
  switch (state.status) {
    case "modified":
      return { text: state.draft, hash: state.disk.hash }
    case "diverged":
      return { text: state.draft, hash: state.base?.hash ?? null }
    case "missing":
      return state.draft === null ? null : { text: state.draft, hash: state.base?.hash ?? null }
    case "clean":
    case "readonly":
      return null
    case "loading":
    case "large":
    case "error":
    case "saving":
      return undefined
  }
}

/** The bytes a draft takes in storage. */
export function draftSize(draft: StoredDraft): number {
  return utf8Length(JSON.stringify(draft))
}

/**
 * Whether a draft fits in storage next to the other stored drafts. A draft that does not fit is not stored; no other
 * draft makes room for it.
 */
export function fits(stored: ReadonlyMap<string, StoredDraft>, key: string, draft: StoredDraft): boolean {
  let total = draftSize(draft)
  for (const [other, entry] of stored) {
    if (other !== key) total += draftSize(entry)
    if (total > DRAFTS_LIMIT) return false
  }
  return true
}

function utf8Length(text: string): number {
  let length = 0
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (code < 0x80) length += 1
    else if (code < 0x800) length += 2
    else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1)
      if (next >= 0xdc00 && next <= 0xdfff) {
        length += 4
        i++
      } else length += 3
    } else length += 3
  }
  return length
}

/** An open session, as far as restoring needs it. */
export type SessionPlace = {
  key: string
  server: string
  /** The session's workspace folder; undefined while the server has not reported it. */
  root: string | undefined
}

/**
 * The session to open a restored draft's tab in: the one the file was last edited in, else the first open session
 * of the same workspace. "wait" while a session that could be the one has no known workspace yet; undefined when no
 * open session has the workspace.
 */
export function restoreSession(
  key: string,
  draft: StoredDraft,
  sessions: readonly SessionPlace[],
): SessionPlace | "wait" | undefined {
  const inWorkspace = (session: SessionPlace) =>
    session.root !== undefined &&
    session.server === draft.server &&
    documentKey(session.server, session.root, draft.path) === key

  const own = sessions.find((session) => session.key === draft.session)
  if (own) {
    if (own.root === undefined) return "wait"
    if (inWorkspace(own)) return own
  }

  const first = sessions.find(inWorkspace)
  if (first) return first
  return sessions.some((session) => session.root === undefined) ? "wait" : undefined
}
