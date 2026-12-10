import { describe, expect, test } from "bun:test"
import type { DocumentState } from "./document"
import {
  DRAFTS_LIMIT,
  DRAFTS_VERSION,
  draftOf,
  draftSize,
  fits,
  readDrafts,
  restoreSession,
  type SessionPlace,
  type StoredDraft,
} from "./drafts"
import { documentKey } from "./store"

const ROOT = "C:\\work"
const draft = (path: string, text = "x", extra: Partial<StoredDraft> = {}): StoredDraft => ({
  server: "local",
  root: ROOT,
  path,
  session: null,
  text,
  hash: "h",
  ...extra,
})
const keyOf = (entry: StoredDraft) => documentKey(entry.server, entry.root, entry.path)!

const disk = { text: "a", bom: false, eol: "\n" as const, hash: "h1" }

describe("readDrafts", () => {
  test("reads the drafts of the current version", () => {
    const entry = draft("src/a.ts")
    const drafts = readDrafts({ version: DRAFTS_VERSION, drafts: { [keyOf(entry)]: entry } })
    expect([...drafts]).toEqual([[keyOf(entry), entry]])
  })

  test("ignores another version", () => {
    const entry = draft("src/a.ts")
    expect(readDrafts({ version: DRAFTS_VERSION + 1, drafts: { [keyOf(entry)]: entry } }).size).toBe(0)
    expect(readDrafts(undefined).size).toBe(0)
    expect(readDrafts({ version: DRAFTS_VERSION, drafts: [] }).size).toBe(0)
  })

  test("skips malformed entries and entries under another key, keeping the rest", () => {
    const good = draft("a.ts")
    const outside = draft("../b.ts")
    const drafts = readDrafts({
      version: DRAFTS_VERSION,
      drafts: {
        [keyOf(good)]: good,
        bad: { ...good, text: 1 },
        other: draft("c.ts"),
        outside,
        [keyOf(draft("d.ts"))]: { ...draft("d.ts"), hash: undefined },
      },
    })
    expect([...drafts.keys()]).toEqual([keyOf(good)])
  })

  test("every spelling of a path is one key", () => {
    expect(keyOf(draft("SRC\\A.ts"))).toBe(keyOf(draft("src/a.ts")))
  })
})

describe("draftOf", () => {
  test("keeps the draft and the file it started from", () => {
    expect(draftOf({ status: "modified", disk, draft: "b" })).toEqual({ text: "b", hash: "h1" })
    expect(
      draftOf({ status: "diverged", base: disk, disk: { kind: "binary" }, draft: "b", error: "offline" }),
    ).toEqual({ text: "b", hash: "h1" })
    expect(draftOf({ status: "missing", base: null, draft: "b" })).toEqual({ text: "b", hash: null })
  })

  test("is null without a draft, so a stored one goes", () => {
    expect(draftOf({ status: "clean", disk })).toBeNull()
    expect(draftOf({ status: "missing", base: disk, draft: null })).toBeNull()
    expect(draftOf({ status: "readonly", reason: "binary", text: null })).toBeNull()
  })

  test("is unknown while loading or writing, so a stored one stays", () => {
    const states: DocumentState[] = [
      { status: "loading" },
      { status: "large" },
      { status: "error", message: "offline" },
      { status: "saving", previous: { status: "modified", disk, draft: "b" }, writing: disk },
    ]
    for (const state of states) expect(draftOf(state)).toBeUndefined()
  })
})

describe("fits", () => {
  const big = (path: string, share: number) => draft(path, "x".repeat(Math.floor(DRAFTS_LIMIT * share)))

  test("counts every stored draft but the one it replaces", () => {
    const a = big("a.ts", 0.6)
    const stored = new Map([[keyOf(a), a]])
    expect(fits(stored, keyOf(a), big("a.ts", 0.9))).toBe(true)
    expect(fits(stored, keyOf(draft("b.ts")), big("b.ts", 0.3))).toBe(true)
    expect(fits(stored, keyOf(draft("b.ts")), big("b.ts", 0.5))).toBe(false)
  })

  test("measures UTF-8 bytes", () => {
    expect(draftSize(draft("a", "é")) - draftSize(draft("a", "e"))).toBe(1)
    expect(draftSize(draft("a", "€")) - draftSize(draft("a", "e"))).toBe(2)
    expect(draftSize(draft("a", "😀")) - draftSize(draft("a", "e"))).toBe(3)
  })
})

describe("restoreSession", () => {
  const entry = draft("src/a.ts", "x", { session: "s2" })
  const key = keyOf(entry)
  const place = (key: string, root: string | undefined, server = "local"): SessionPlace => ({ key, server, root })

  test("prefers the session the file was last edited in", () => {
    const own = place("s2", "c:/work/")
    expect(restoreSession(key, entry, [place("s1", ROOT), own])).toBe(own)
  })

  test("else the first open session of the workspace", () => {
    const first = place("s3", ROOT)
    expect(restoreSession(key, entry, [place("s1", "C:\\other"), first, place("s4", ROOT)])).toBe(first)
    // The last session moved to another workspace.
    expect(restoreSession(key, entry, [place("s2", "C:\\other"), first])).toBe(first)
  })

  test("never a session of another server or a nested workspace", () => {
    expect(restoreSession(key, entry, [place("s1", ROOT, "remote"), place("s3", "C:\\work\\src")])).toBeUndefined()
  })

  test("waits while a session that could take it has no workspace yet", () => {
    expect(restoreSession(key, entry, [place("s2", undefined), place("s3", ROOT)])).toBe("wait")
    expect(restoreSession(key, entry, [place("s1", undefined)])).toBe("wait")
    expect(restoreSession(key, entry, [])).toBeUndefined()
  })
})
