import { describe, expect, test } from "bun:test"
import { DocumentStore, documentKey } from "./store"

describe("DocumentStore", () => {
  const key = documentKey("server", "/work", "a.txt")

  test("creates a document on load and ignores other events before", () => {
    const store = new DocumentStore()
    expect(store.dispatch(key, { type: "edit", text: "x" })).toBeUndefined()
    expect(store.get(key)).toBeUndefined()

    store.dispatch(key, { type: "load" })
    store.dispatch(key, { type: "loaded", file: { kind: "text", text: "a", bom: false } })
    expect(store.get(key)).toEqual({ status: "clean", disk: { text: "a", bom: false } })
    expect(store.keys()).toEqual([key])
  })

  test("notifies only real changes", () => {
    const store = new DocumentStore()
    const seen: string[] = []
    const stop = store.subscribe((changed, state) => seen.push(`${changed === key}:${state?.status}`))

    store.dispatch(key, { type: "load" })
    store.dispatch(key, { type: "load" })
    store.dispatch(key, { type: "loaded", file: { kind: "text", text: "a", bom: false } })
    store.dispatch(key, { type: "edit", text: "a" })
    store.delete(key)
    stop()
    store.dispatch(key, { type: "load" })

    expect(seen).toEqual(["true:loading", "true:clean", "true:undefined"])
  })

  test("keys keep server, workspace and path apart", () => {
    expect(documentKey("a", "b/c", "d")).not.toBe(documentKey("a", "b", "c/d"))
  })
})
