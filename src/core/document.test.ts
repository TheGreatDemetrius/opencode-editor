import { describe, expect, test } from "bun:test"
import { editorText, isModified, transition, type DocumentEvent, type DocumentState } from "./document"
import type { DecodedFile } from "./text"

const file = (text: string, bom = false): DecodedFile => ({ kind: "text", text, bom })

/** Applies events in order from `start`. */
const run = (start: DocumentState, ...events: DocumentEvent[]) => events.reduce(transition, start)

const loaded = (text: string, bom = false) => run({ status: "loading" }, { type: "loaded", file: file(text, bom) })

describe("loading", () => {
  test("opens a text file clean", () => {
    expect(loaded("a", true)).toEqual({ status: "clean", disk: { text: "a", bom: true } })
  })

  test("opens other files read-only", () => {
    expect(run({ status: "loading" }, { type: "loaded", file: { kind: "binary" } })).toEqual({
      status: "readonly",
      reason: "binary",
      text: null,
    })
    expect(
      run({ status: "loading" }, { type: "loaded", file: { kind: "readonly", text: "é", reason: "invalid-utf-8" } }),
    ).toEqual({ status: "readonly", reason: "invalid-utf-8", text: "é" })
  })

  test("reports a missing file, a large file and a failed read", () => {
    expect(run({ status: "loading" }, { type: "loaded", file: null })).toEqual({
      status: "missing",
      base: null,
      draft: null,
    })
    expect(run({ status: "loading" }, { type: "tooLarge", size: 3e6 })).toEqual({ status: "large", size: 3e6 })
    expect(run({ status: "loading" }, { type: "failed", message: "offline" })).toEqual({
      status: "error",
      message: "offline",
    })
  })

  test("ignores a late read once loaded", () => {
    const state = loaded("a")
    expect(transition(state, { type: "loaded", file: file("b") })).toBe(state)
  })

  test("reload drops the draft", () => {
    const state = run(loaded("a"), { type: "edit", text: "b" }, { type: "load" }, { type: "loaded", file: file("c") })
    expect(state).toEqual({ status: "clean", disk: { text: "c", bom: false } })
  })
})

describe("editing", () => {
  test("keeps a draft only while the text differs from the disk", () => {
    const modified = run(loaded("a"), { type: "edit", text: "ab" })
    expect(modified).toEqual({ status: "modified", disk: { text: "a", bom: false }, draft: "ab" })
    expect(isModified(modified)).toBe(true)
    expect(editorText(modified)).toBe("ab")

    const back = transition(modified, { type: "edit", text: "a" })
    expect(back).toEqual({ status: "clean", disk: { text: "a", bom: false } })
    expect(isModified(back)).toBe(false)
  })

  test("discard takes the disk", () => {
    expect(run(loaded("a"), { type: "edit", text: "b" }, { type: "discard" })).toEqual(loaded("a"))
  })

  test("ignores edits of read-only documents", () => {
    const state: DocumentState = { status: "readonly", reason: "utf-16", text: "a" }
    expect(transition(state, { type: "edit", text: "b" })).toBe(state)
  })
})

describe("changes on disk", () => {
  test("a clean document follows the disk", () => {
    expect(run(loaded("a"), { type: "diskChanged", file: file("b") })).toEqual(loaded("b"))
  })

  test("an edited document keeps its text and is marked", () => {
    const state = run(loaded("a"), { type: "edit", text: "b" }, { type: "diskChanged", file: file("c") })
    expect(state).toEqual({
      status: "diverged",
      base: { text: "a", bom: false },
      disk: file("c"),
      draft: "b",
    })
    expect(editorText(state)).toBe("b")
  })

  test("a change back to the base clears the mark", () => {
    const state = run(
      loaded("a"),
      { type: "edit", text: "b" },
      { type: "diskChanged", file: file("c") },
      { type: "diskChanged", file: file("a") },
    )
    expect(state).toEqual({ status: "modified", disk: { text: "a", bom: false }, draft: "b" })
  })

  test("the disk catching up with the draft makes it clean", () => {
    const state = run(loaded("a"), { type: "edit", text: "b" }, { type: "diskChanged", file: file("b") })
    expect(state).toEqual(loaded("b"))
  })

  test("editing to the new disk text makes it clean", () => {
    const state = run(
      loaded("a"),
      { type: "edit", text: "b" },
      { type: "diskChanged", file: file("c") },
      { type: "edit", text: "c" },
    )
    expect(state).toEqual(loaded("c"))
  })

  test("discard in a conflict takes the new disk", () => {
    const state = run(
      loaded("a"),
      { type: "edit", text: "b" },
      { type: "diskChanged", file: file("c") },
      { type: "discard" },
    )
    expect(state).toEqual(loaded("c"))
  })

  test("a deleted file without edits shows only a message", () => {
    const state = run(loaded("a"), { type: "diskChanged", file: null })
    expect(state).toEqual({ status: "missing", base: { text: "a", bom: false }, draft: null })
    expect(editorText(state)).toBeNull()
  })

  test("a deleted file with edits keeps its text and can be saved again", () => {
    const missing = run(loaded("a", true), { type: "edit", text: "b" }, { type: "diskChanged", file: null })
    expect(missing).toEqual({ status: "missing", base: { text: "a", bom: true }, draft: "b" })
    expect(editorText(missing)).toBe("b")

    const saving = transition(missing, { type: "save" })
    expect(saving).toMatchObject({ status: "saving", writing: { text: "b", bom: true } })
    expect(transition(saving, { type: "saved" })).toEqual(loaded("b", true))
  })

  test("a file that comes back is compared with the draft", () => {
    const missing = run(loaded("a"), { type: "edit", text: "b" }, { type: "diskChanged", file: null })
    expect(transition(missing, { type: "diskChanged", file: file("a") })).toMatchObject({ status: "modified" })
    expect(transition(missing, { type: "diskChanged", file: file("c") })).toMatchObject({ status: "diverged" })

    const gone = run(loaded("a"), { type: "diskChanged", file: null }, { type: "diskChanged", file: file("c") })
    expect(gone).toEqual(loaded("c"))
  })

  test("a file that turns binary under edits diverges, and discard opens it read-only", () => {
    const state = run(loaded("a"), { type: "edit", text: "b" }, { type: "diskChanged", file: { kind: "binary" } })
    expect(state).toMatchObject({ status: "diverged", disk: { kind: "binary" } })
    expect(transition(state, { type: "discard" })).toEqual({ status: "readonly", reason: "binary", text: null })
  })
})

describe("saving", () => {
  const modified = run(loaded("a", true), { type: "edit", text: "b" })

  test("writes the draft with the file's BOM", () => {
    const saving = transition(modified, { type: "save" })
    expect(saving).toMatchObject({ status: "saving", previous: modified, writing: { text: "b", bom: true } })
    expect(isModified(saving)).toBe(true)
    expect(transition(saving, { type: "saved" })).toEqual(loaded("b", true))
  })

  test("does nothing without a draft", () => {
    const clean = loaded("a")
    expect(transition(clean, { type: "save" })).toBe(clean)
  })

  test("a late result keeps newer edits as a draft", () => {
    const state = run(modified, { type: "save" }, { type: "edit", text: "bc" }, { type: "saved" })
    expect(state).toEqual({ status: "modified", disk: { text: "b", bom: true }, draft: "bc" })
  })

  test("a failed save keeps the draft and the reason until a save succeeds", () => {
    const failed = run(modified, { type: "save" }, { type: "edit", text: "bc" }, { type: "saveFailed", message: "x" })
    expect(failed).toEqual({ status: "modified", disk: { text: "a", bom: true }, draft: "bc", error: "x" })

    const edited = transition(failed, { type: "edit", text: "bcd" })
    expect(edited).toMatchObject({ error: "x" })
    expect(run(edited, { type: "save" }, { type: "saved" })).toEqual(loaded("bcd", true))
  })

  test("save anyway in a conflict overwrites the disk", () => {
    const state = run(
      modified,
      { type: "diskChanged", file: file("c") },
      { type: "save" },
      { type: "diskChanged", file: file("b", true) },
      { type: "saved" },
    )
    expect(state).toEqual(loaded("b", true))
  })

  test("a change seen while writing applies if the write fails", () => {
    const state = run(
      modified,
      { type: "save" },
      { type: "diskChanged", file: null },
      { type: "saveFailed", message: "x" },
    )
    expect(state).toEqual({ status: "missing", base: { text: "a", bom: true }, draft: "b", error: "x" })
  })

  test("a second save waits for the first", () => {
    const saving = transition(modified, { type: "save" })
    expect(transition(saving, { type: "save" })).toBe(saving)
  })
})
