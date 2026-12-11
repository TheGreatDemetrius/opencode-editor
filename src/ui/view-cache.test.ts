import { describe, expect, test } from "bun:test"
import { EditorState } from "@codemirror/state"
import { ViewCache, type RevealRequest } from "./view-cache"

const request: RevealRequest = { line: 42 }

describe("ViewCache reveal", () => {
  test("keeps a request until a document is shown, and hands it out once", () => {
    const views = new ViewCache()
    views.reveal("a", request)
    expect(views.take("a")).toEqual(request)
    expect(views.take("a")).toBeUndefined()
  })

  test("does not keep a request the editor on screen applied", () => {
    const views = new ViewCache()
    const applied: string[] = []
    views.listenReveal((key) => {
      applied.push(key)
      return true
    })
    views.reveal("a", request)
    expect(applied).toEqual(["a"])
    expect(views.take("a")).toBeUndefined()
  })

  test("clears only the request of the tab that asked", () => {
    const views = new ViewCache()
    views.reveal("a", { line: 1, tab: "a" })
    views.clearReveal("a", "b")
    expect(views.take("a")).toEqual({ line: 1, tab: "a" })
    views.reveal("a", { line: 2, tab: "a" })
    views.clearReveal("a", "a")
    expect(views.take("a")).toBeUndefined()
  })

  test("clears any request without a tab", () => {
    const views = new ViewCache()
    views.reveal("a", { line: 1, tab: "a" })
    views.clearReveal("a")
    expect(views.take("a")).toBeUndefined()
  })

  test("delete drops the entry and its request", () => {
    const views = new ViewCache()
    views.set("a", {
      state: EditorState.create({ doc: "" }),
      synced: "",
      pending: 0,
      status: "loading",
    })
    views.reveal("a", request)
    views.delete("a")
    expect(views.get("a")).toBeUndefined()
    expect(views.take("a")).toBeUndefined()
  })
})
