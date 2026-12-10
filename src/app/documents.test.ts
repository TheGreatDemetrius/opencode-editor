import { describe, expect, test } from "bun:test"
import type { ReadEvent } from "../core/store"
import { decodeFile } from "../core/text"
import { Documents } from "./documents"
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
