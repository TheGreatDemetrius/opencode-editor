import { describe, expect, test } from "bun:test"
import type { ReadEvent } from "../core/store"
import { decodeFile } from "../core/text"
import { Documents, type ConflictChoice } from "./documents"
import type { Drafts } from "./drafts"
import type { FileAccess } from "./files"

const found = (text: string): ReadEvent => ({ type: "loaded", file: decodeFile(new TextEncoder().encode(text), "\n") })
const gone: ReadEvent = { type: "loaded", file: null }

async function setup() {
  const disk = { read: found("a") }
  const discarded: string[] = []
  const files = { read: async () => disk.read } as unknown as FileAccess
  const drafts = {
    changed() {},
    edited() {},
    take: () => undefined,
    discard: (key: string) => void discarded.push(key),
  } as unknown as Drafts
  const failures: string[] = []
  const documents = new Documents(files, drafts, (_, message) => void failures.push(message))
  const target = documents.locate("local", "/work", "a.ts")!

  documents.open(target)
  await Bun.sleep(0)
  documents.edit(target.key, "ab", false, "s1")
  disk.read = gone
  // A revert of a deleted file leaves the document missing, with the text it had.
  await documents.revert(target.key, async () => true)
  await Bun.sleep(0)
  documents.edit(target.key, "ax", false, "s1")

  const revert = async (read: ReadEvent) => {
    disk.read = read
    await documents.revert(target.key, async () => true)
    await Bun.sleep(0)
    return documents.current(target.key)
  }
  return { key: target.key, discarded, failures, revert }
}

describe("reverting a deleted file", () => {
  test("drops the edits and keeps the last text while the file is gone", async () => {
    const { revert } = await setup()
    expect(await revert(gone)).toMatchObject({ status: "missing", base: { text: "a" }, draft: null })
  })

  test("reads a file that came back", async () => {
    const { revert } = await setup()
    expect(await revert(found("c"))).toMatchObject({ status: "clean", disk: { text: "c" } })
  })

  test("keeps the edits when the read fails, and says why", async () => {
    const { failures, revert } = await setup()
    expect(await revert({ type: "failed", message: "offline" })).toMatchObject({ status: "missing", draft: "ax" })
    expect(failures).toEqual(["offline"])
  })

  test("a file now over the size limit waits to be opened", async () => {
    const { discarded, key, revert } = await setup()
    expect(await revert({ type: "tooLarge" })).toEqual({ status: "large" })
    expect(discarded).toEqual([key])
  })
})

describe("saving", () => {
  async function edited(draft?: { text: string; hash: string }) {
    const disk = { read: found("a") }
    const writes: string[] = []
    const files = {
      read: async () => disk.read,
      write: async (_: unknown, bytes: Uint8Array) => void writes.push(new TextDecoder().decode(bytes)),
      lineEnding: () => "\n",
    } as unknown as FileAccess
    const drafts = { changed() {}, edited() {}, take: () => draft, discard() {} } as unknown as Drafts
    const documents = new Documents(files, drafts, () => {})
    const target = documents.locate("local", "/work", "a.ts")!
    documents.open(target)
    await Bun.sleep(0)
    if (!draft) documents.edit(target.key, "ab", false, "s1")

    let asked = 0
    const save = async (choice?: ConflictChoice) => {
      await documents.save(target.key, async () => (asked++, choice))
      return documents.current(target.key)
    }
    return { disk, writes, save, asked: () => asked }
  }

  test("writes without asking while the file is as editing started", async () => {
    const { writes, save, asked } = await edited()
    expect(await save()).toMatchObject({ status: "clean", disk: { text: "ab" } })
    expect(writes).toEqual(["ab"])
    expect(asked()).toBe(0)
  })

  test("a dismissed conflict writes nothing and keeps the edits", async () => {
    const { disk, writes, save, asked } = await edited()
    disk.read = found("c")
    expect(await save()).toMatchObject({ status: "diverged", draft: "ab" })
    expect(writes).toEqual([])
    expect(asked()).toBe(1)
  })

  test("Overwrite writes the edits over the changed file", async () => {
    const { disk, writes, save } = await edited()
    disk.read = found("c")
    expect(await save("overwrite")).toMatchObject({ status: "clean", disk: { text: "ab" } })
    expect(writes).toEqual(["ab"])
  })

  test("Revert takes the changed file", async () => {
    const { disk, writes, save } = await edited()
    disk.read = found("c")
    expect(await save("revert")).toMatchObject({ status: "clean", disk: { text: "c" } })
    expect(writes).toEqual([])
  })

  test("asks for a restored draft of a file changed meanwhile", async () => {
    const { writes, save, asked } = await edited({ text: "mine", hash: "old" })
    await save()
    expect(asked()).toBe(1)
    expect(writes).toEqual([])
  })

  test("creates a deleted file without asking", async () => {
    const { disk, writes, save, asked } = await edited()
    disk.read = gone
    await save()
    expect(writes).toEqual(["ab"])
    expect(asked()).toBe(0)
  })

  test("writes nothing when the file cannot be read", async () => {
    const { disk, writes, save } = await edited()
    disk.read = { type: "failed", message: "offline" }
    expect(await save()).toMatchObject({ status: "modified", draft: "ab", error: "offline" })
    expect(writes).toEqual([])
  })
})

describe("saving in order", () => {
  /** A document edited to "ab" over the file "a", whose next write waits until released. */
  async function edited() {
    const disk = { read: found("a") }
    const writes: string[] = []
    let gate: Promise<void> | undefined
    let release!: () => void
    const files = {
      read: async () => disk.read,
      write: async (_: unknown, bytes: Uint8Array) => {
        const text = new TextDecoder().decode(bytes)
        writes.push(text)
        disk.read = found(text)
        const wait = gate
        gate = undefined
        if (wait) await wait
      },
      lineEnding: () => "\n",
    } as unknown as FileAccess
    const drafts = { changed() {}, edited() {}, take: () => undefined, discard() {} } as unknown as Drafts
    const documents = new Documents(files, drafts, () => {})
    const target = documents.locate("local", "/work", "a.ts")!

    documents.open(target)
    await Bun.sleep(0)
    documents.edit(target.key, "ab", false, "s1")

    const hold = () => {
      gate = new Promise<void>((resolve) => (release = resolve))
    }
    const save = () => documents.save(target.key, async () => undefined)
    return { documents, key: target.key, writes, hold, release: () => release(), save }
  }

  test("a save asked while one runs waits and writes the latest text", async () => {
    const { documents, key, writes, hold, release, save } = await edited()
    hold()
    const first = save()
    await Bun.sleep(0)
    expect(writes).toEqual(["ab"])

    documents.edit(key, "abc", false, "s1")
    const second = save()
    release()
    await Promise.all([first, second])

    expect(writes).toEqual(["ab", "abc"])
    expect(documents.current(key)).toMatchObject({ status: "clean", disk: { text: "abc" } })
  })

  test("only the last save that waits runs", async () => {
    const { documents, key, writes, hold, release, save } = await edited()
    hold()
    const first = save()
    await Bun.sleep(0)

    documents.edit(key, "abc", false, "s1")
    const dropped = save()
    documents.edit(key, "abcd", false, "s1")
    const last = save()
    // The dropped save will never run, so it does not wait for the write.
    await dropped

    release()
    await Promise.all([first, last])

    expect(writes).toEqual(["ab", "abcd"])
    expect(documents.current(key)).toMatchObject({ status: "clean", disk: { text: "abcd" } })
  })
})

describe("changes on disk", () => {
  async function opened(text: string) {
    const disk = { read: found(text) }
    const files = { read: async () => disk.read } as unknown as FileAccess
    const drafts = { changed() {}, edited() {}, take: () => undefined, discard() {} } as unknown as Drafts
    const documents = new Documents(files, drafts, () => {})
    const target = documents.locate("local", "/work", "a.ts")!

    documents.open(target)
    await Bun.sleep(0)
    return {
      documents,
      key: target.key,
      disk,
      refresh: async (read: ReadEvent) => {
        disk.read = read
        await documents.refresh(target)
        return documents.current(target.key)
      },
    }
  }

  test("a document without edits follows the file", async () => {
    const { refresh } = await opened("a")
    expect(await refresh(found("b"))).toMatchObject({ status: "clean", disk: { text: "b" } })
  })

  test("a document with edits keeps them, over the file, until Save asks", async () => {
    const { documents, key, refresh } = await opened("a")
    documents.edit(key, "ab", false, "s1")
    expect(await refresh(found("c"))).toMatchObject({ status: "diverged", draft: "ab", disk: { text: "c" } })
  })

  test("a deleted file keeps its last text and its edits", async () => {
    const { documents, key, refresh } = await opened("a")
    documents.edit(key, "ab", false, "s1")
    expect(await refresh(gone)).toMatchObject({ status: "missing", base: { text: "a" }, draft: "ab" })
  })

  test("a file that came back is read again", async () => {
    const { documents, key, refresh } = await opened("a")
    documents.edit(key, "ab", false, "s1")
    await refresh(gone)
    expect(await refresh(found("c"))).toMatchObject({ status: "diverged", draft: "ab", disk: { text: "c" } })
  })

  test("a failed read changes nothing", async () => {
    const { refresh } = await opened("a")
    expect(await refresh({ type: "failed", message: "offline" })).toMatchObject({
      status: "clean",
      disk: { text: "a" },
    })
  })
})
