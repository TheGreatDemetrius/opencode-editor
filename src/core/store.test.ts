import { describe, expect, test } from "bun:test"
import { DocumentStore, documentKey } from "./store"
import type { DecodedFile } from "./text"

const file = (text: string): DecodedFile => ({ kind: "text", text, bom: false })
const key = documentKey("server", "/work", "a.txt")!

/** A store with one clean document holding `text`. */
const opened = (text = "a") => {
  const store = new DocumentStore()
  store.resolve(key, store.load(key), { type: "loaded", file: file(text) })
  return store
}

describe("DocumentStore", () => {
  test("creates a document on load and ignores other events before", () => {
    const store = new DocumentStore()
    expect(store.dispatch(key, { type: "edit", text: "x" })).toBeUndefined()
    expect(store.resolve(key, 1, { type: "loaded", file: file("x") })).toBeUndefined()
    expect(store.get(key)).toBeUndefined()

    const read = store.load(key)
    store.resolve(key, read, { type: "loaded", file: file("a") })
    expect(store.get(key)).toEqual({ status: "clean", disk: { text: "a", bom: false } })
    expect(store.keys()).toEqual([key])
  })

  test("notifies only real changes", () => {
    const store = new DocumentStore()
    const seen: string[] = []
    const stop = store.subscribe((changed, state) => seen.push(`${changed === key}:${state?.status}`))

    store.load(key)
    const read = store.load(key)
    store.resolve(key, read, { type: "loaded", file: file("a") })
    store.dispatch(key, { type: "edit", text: "a" })
    store.delete(key)
    stop()
    store.load(key)

    expect(seen).toEqual(["true:loading", "true:clean", "true:undefined"])
  })
})

describe("reads finishing out of order", () => {
  test("only the latest load applies", () => {
    const store = new DocumentStore()
    const first = store.load(key)
    const second = store.load(key)

    store.resolve(key, second, { type: "loaded", file: file("new") })
    store.resolve(key, first, { type: "loaded", file: file("old") })
    expect(store.get(key)).toEqual({ status: "clean", disk: { text: "new", bom: false } })
  })

  test("an earlier load finishing first is not applied either", () => {
    const store = new DocumentStore()
    const first = store.load(key)
    store.load(key)

    store.resolve(key, first, { type: "loaded", file: file("old") })
    expect(store.get(key)).toEqual({ status: "loading" })
  })

  test("a change on disk does not finish a load", () => {
    const store = new DocumentStore()
    const load = store.load(key)
    const change = store.startRead(key)

    store.resolve(key, change, { type: "diskChanged", file: file("x") })
    expect(store.get(key)).toEqual({ status: "loading" })
    store.resolve(key, load, { type: "loaded", file: file("a") })
    expect(store.get(key)).toEqual({ status: "clean", disk: { text: "a", bom: false } })
  })

  test("an older read of a change does not replace a newer one", () => {
    const store = opened()
    const older = store.startRead(key)
    const newer = store.startRead(key)

    store.resolve(key, newer, { type: "diskChanged", file: file("c") })
    store.resolve(key, older, { type: "diskChanged", file: file("b") })
    expect(store.get(key)).toEqual({ status: "clean", disk: { text: "c", bom: false } })
  })

  test("a newer read with the same content still drops older ones", () => {
    const store = opened("a")
    const older = store.startRead(key)
    const newer = store.startRead(key)

    store.resolve(key, newer, { type: "diskChanged", file: file("a") })
    store.resolve(key, older, { type: "diskChanged", file: file("b") })
    expect(store.get(key)).toEqual({ status: "clean", disk: { text: "a", bom: false } })
  })

  test("a read started before a load finished is dropped", () => {
    const store = opened("a")
    const change = store.startRead(key)
    store.resolve(key, store.load(key), { type: "loaded", file: file("b") })

    store.resolve(key, change, { type: "diskChanged", file: file("a") })
    expect(store.get(key)).toEqual({ status: "clean", disk: { text: "b", bom: false } })
  })

  test("a read started before a save completed does not bring back the old text", () => {
    const store = opened("a")
    store.dispatch(key, { type: "edit", text: "b" })
    store.dispatch(key, { type: "save" })
    const change = store.startRead(key)
    store.dispatch(key, { type: "saved" })

    store.resolve(key, change, { type: "diskChanged", file: file("a") })
    expect(store.get(key)).toEqual({ status: "clean", disk: { text: "b", bom: false } })

    store.resolve(key, store.startRead(key), { type: "diskChanged", file: file("c") })
    expect(store.get(key)).toEqual({ status: "clean", disk: { text: "c", bom: false } })
  })

  test("a deleted document drops its pending reads", () => {
    const store = opened()
    const change = store.startRead(key)
    store.delete(key)

    expect(store.resolve(key, change, { type: "diskChanged", file: file("b") })).toBeUndefined()
    expect(store.get(key)).toBeUndefined()
  })
})

describe("document keys", () => {
  test("every spelling of a path gives one key", () => {
    const root = "C:\\Users\\me\\project"
    const keys = ["src\\a.ts", "./src/a.ts", "SRC/A.ts", "c:/users/me/project/src/a.ts"].map((path) =>
      documentKey("server", root, path),
    )
    expect(new Set(keys).size).toBe(1)
    expect(documentKey("server", "c:/users/me/project/", "src/a.ts")).toBe(keys[0]!)
  })

  test("case matters under a POSIX root", () => {
    expect(documentKey("s", "/work", "a.ts")).not.toBe(documentKey("s", "/work", "A.ts"))
  })

  test("servers and workspaces stay apart", () => {
    expect(documentKey("a", "/work", "x")).not.toBe(documentKey("b", "/work", "x"))
    expect(documentKey("s", "/work/b", "c")).not.toBe(documentKey("s", "/work", "b/c"))
  })

  test("paths outside the workspace have no key", () => {
    expect(documentKey("s", "/work", "../x")).toBeUndefined()
  })

  test("locate keeps the first spelling until the document is forgotten", () => {
    const store = new DocumentStore()
    const root = "C:\\project"
    const first = store.locate("s", root, "Src\\App.ts")!
    expect(first.path).toBe("Src/App.ts")
    expect(store.locate("s", root, "C:\\PROJECT\\src\\app.ts")).toEqual(first)
    expect(store.locate("s", root, "..\\x")).toBeUndefined()

    store.delete(first.key)
    expect(store.locate("s", root, "src/app.ts")).toEqual({ key: first.key, path: "src/app.ts" })
  })
})
