import { describe, expect, test } from "bun:test"
import type { Context } from "@opencode/plugin/gui"
import type { ReadEvent } from "../core/store"
import { decodeFile } from "../core/text"
import { Documents } from "./documents"
import type { Drafts } from "./drafts"
import type { FileAccess } from "./files"
import { FileWatcher } from "./watch"

const found = (text: string): ReadEvent => ({ type: "loaded", file: decodeFile(new TextEncoder().encode(text), "\n") })
const gone: ReadEvent = { type: "loaded", file: null }

/** An event stream whose events the test pushes. */
function stream() {
  const queue: unknown[] = []
  let wake: (() => void) | undefined
  let ended = false
  const iterable = {
    [Symbol.asyncIterator]() {
      return {
        async next() {
          while (queue.length === 0 && !ended) {
            await new Promise<void>((resolve) => (wake = resolve))
          }
          return queue.length > 0 ? { done: false as const, value: queue.shift() } : { done: true as const, value: undefined }
        },
        async return() {
          ended = true
          return { done: true as const, value: undefined }
        },
      }
    },
  }
  return {
    iterable,
    push(value: unknown) {
      queue.push(value)
      wake?.()
      wake = undefined
    },
  }
}

/** A document opened over the file "a", watched by a watcher of a fake server. */
async function setup() {
  const disk = { read: found("a") }
  const files = { read: async () => disk.read } as unknown as FileAccess
  const drafts = { changed() {}, edited() {}, take: () => undefined, discard() {} } as unknown as Drafts
  const documents = new Documents(files, drafts, () => {})
  const target = documents.locate("local", "C:\\work", "src\\a.ts")!

  const events = stream()
  const watched: string[] = []
  const unwatched: string[] = []
  const server = {
    client: {
      event: { subscribe: () => events.iterable },
      experimental: {
        file: {
          watch: async (input: { path: string }) => void watched.push(input.path),
          unwatch: async (input: { path: string }) => void unwatched.push(input.path),
        },
      },
    },
  }
  const owner = new AbortController()
  const ctx = {
    signal: owner.signal,
    servers: { get: (id: string) => (id === "local" ? server : undefined) },
  } as unknown as Context

  new FileWatcher(ctx, documents)
  documents.open(target)
  await Bun.sleep(1)

  const change = async (file: string, read: ReadEvent = found("b")) => {
    disk.read = read
    events.push({ type: "filesystem.changed", location: { directory: "C:\\work" }, data: { file, event: "change" } })
    await Bun.sleep(1)
    return documents.current(target.key)
  }
  return { documents, target, watched, unwatched, events, change, disconnect: () => owner.abort() }
}

describe("watching files", () => {
  test("asks the server to watch a file when its document opens", async () => {
    const { watched } = await setup()
    expect(watched).toEqual(["src/a.ts"])
  })

  test("watches again when the server connects, as a restart forgets watches", async () => {
    const { events, watched } = await setup()
    events.push({ type: "server.connected" })
    await Bun.sleep(1)
    expect(watched).toEqual(["src/a.ts", "src/a.ts"])
  })

  test("a relative path of the event reads the file again", async () => {
    const { change } = await setup()
    expect(await change("src\\a.ts")).toMatchObject({ status: "clean", disk: { text: "b" } })
  })

  test("an absolute path of the event reads the file again", async () => {
    const { change } = await setup()
    expect(await change("C:\\work\\src\\a.ts")).toMatchObject({ status: "clean", disk: { text: "b" } })
  })

  test("an event of another file changes nothing", async () => {
    const { change } = await setup()
    expect(await change("src\\b.ts")).toMatchObject({ status: "clean", disk: { text: "a" } })
  })

  test("a deleted file leaves its last text and marks the document missing", async () => {
    const { change } = await setup()
    expect(await change("src\\a.ts", gone)).toMatchObject({ status: "missing", base: { text: "a" } })
  })

  test("asks to watch again once a missing file is read", async () => {
    const { watched, change } = await setup()
    await change("src\\a.ts", gone)
    await change("src\\a.ts", found("c"))
    expect(watched).toEqual(["src/a.ts", "src/a.ts"])
  })

  test("a forgotten document is unwatched", async () => {
    const { documents, target, unwatched } = await setup()
    documents.release(target.key)
    await Bun.sleep(1)
    expect(unwatched).toEqual(["src/a.ts"])
  })

  test("the watcher stops with the plugin", async () => {
    const { disconnect } = await setup()
    expect(() => disconnect()).not.toThrow()
    await Bun.sleep(1)
  })
})
