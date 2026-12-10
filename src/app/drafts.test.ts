import { describe, expect, test } from "bun:test"
import type { DocumentState } from "../core/document"
import { DRAFTS_LIMIT, DRAFTS_VERSION, EMPTY_DRAFTS, type StoredDrafts } from "../core/drafts"
import { documentKey } from "../core/store"
import { Drafts } from "./drafts"
import type { FileTarget } from "./files"

const target = (path: string): FileTarget => ({
  key: documentKey("local", "/work", path)!,
  server: "local",
  root: "/work",
  path,
})
const disk = { text: "a", bom: false, eol: "\n" as const, hash: "h1" }
const modified = (draft: string): DocumentState => ({ status: "modified", disk, draft })

function setup(initial: StoredDrafts = EMPTY_DRAFTS) {
  const storage = {
    value: structuredClone(initial),
    writes: 0,
    update(mutate: (draft: StoredDrafts) => undefined) {
      const next = structuredClone(storage.value)
      mutate(next)
      storage.value = next
      storage.writes++
    },
  }
  const warned: string[] = []
  const drafts = new Drafts(storage, (file) => warned.push(file.path))
  return { storage, drafts, warned }
}

describe("Drafts", () => {
  test("stores a draft only after the delay, with the session that edited it", () => {
    const { storage, drafts } = setup()
    const a = target("a.ts")
    drafts.edited(a.key, "s1")
    drafts.changed(a.key, modified("ab"), a)
    expect(storage.writes).toBe(0)

    drafts.flush()
    expect(drafts.stored().get(a.key)).toEqual({
      server: "local",
      root: "/work",
      path: "a.ts",
      session: "s1",
      text: "ab",
      hash: "h1",
    })
  })

  test("keeps only the last change before the delay", () => {
    const { storage, drafts } = setup()
    const a = target("a.ts")
    drafts.changed(a.key, modified("ab"), a)
    drafts.changed(a.key, modified("abc"), a)
    drafts.flush()
    expect(storage.writes).toBe(1)
    expect(drafts.take(a.key)).toEqual({ text: "abc", hash: "h1" })
  })

  test("removes the draft at once when the document has none", () => {
    const { storage, drafts } = setup()
    const a = target("a.ts")
    drafts.changed(a.key, modified("ab"), a)
    drafts.flush()
    drafts.changed(a.key, modified("abc"), a)
    drafts.changed(a.key, { status: "clean", disk }, a)
    expect(drafts.stored().size).toBe(0)
    drafts.flush()
    expect(drafts.stored().size).toBe(0)
    expect(storage.writes).toBe(2)
  })

  test("keeps a stored draft while the document loads, writes or is forgotten", () => {
    const { drafts } = setup()
    const a = target("a.ts")
    drafts.changed(a.key, modified("ab"), a)
    drafts.flush()
    drafts.changed(a.key, { status: "loading" }, a)
    drafts.changed(a.key, { status: "error", message: "offline" }, a)
    drafts.changed(a.key, undefined, undefined)
    expect(drafts.take(a.key)).toEqual({ text: "ab", hash: "h1" })
  })

  test("a draft that does not fit stays out, warns once, and leaves the others", () => {
    const { drafts, warned } = setup()
    const a = target("a.ts")
    const b = target("b.ts")
    drafts.changed(a.key, modified("x".repeat(DRAFTS_LIMIT * 0.6)), a)
    drafts.flush()
    drafts.changed(b.key, modified("small"), b)
    drafts.flush()
    drafts.changed(b.key, modified("y".repeat(DRAFTS_LIMIT * 0.5)), b)
    drafts.flush()
    drafts.changed(b.key, modified("z".repeat(DRAFTS_LIMIT * 0.5)), b)
    drafts.flush()

    expect(warned).toEqual(["b.ts"])
    // The older copy would come back in place of newer text.
    expect([...drafts.stored().keys()]).toEqual([a.key])

    drafts.changed(b.key, modified("small again"), b)
    drafts.flush()
    expect(drafts.take(b.key)?.text).toBe("small again")
  })

  test("starts over from a stored value of another version", () => {
    const { storage, drafts } = setup({ version: DRAFTS_VERSION + 1, drafts: { old: { anything: true } } })
    const a = target("a.ts")
    expect(drafts.stored().size).toBe(0)
    drafts.changed(a.key, modified("ab"), a)
    drafts.flush()
    expect(storage.value.version).toBe(DRAFTS_VERSION)
    expect(Object.keys(storage.value.drafts)).toEqual([a.key])
  })

  test("takes the stored session until the document is edited", () => {
    const a = target("a.ts")
    const { drafts } = setup({
      version: DRAFTS_VERSION,
      drafts: { [a.key]: { server: "local", root: "/work", path: "a.ts", session: "s1", text: "ab", hash: "h1" } },
    })
    drafts.take(a.key)
    drafts.changed(a.key, modified("abc"), a)
    drafts.flush()
    expect(drafts.stored().get(a.key)?.session).toBe("s1")

    drafts.edited(a.key, "s2")
    drafts.changed(a.key, modified("abcd"), a)
    drafts.flush()
    expect(drafts.stored().get(a.key)?.session).toBe("s2")
  })
})
