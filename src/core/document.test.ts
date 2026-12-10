import { describe, expect, test } from "bun:test"
import { editorText, isModified, transition, type DocumentEvent, type DocumentState } from "./document"
import { encodeFile, fingerprint, type DecodedFile, type LineEnding } from "./text"

/** A file on disk with this text, as `decodeFile` and a save would describe it. */
const disk = (text: string, bom = false, eol: LineEnding = "\n") => ({
  text,
  bom,
  eol,
  hash: fingerprint(encodeFile(text, bom, eol)),
})
const file = (text: string, bom = false, eol: LineEnding = "\n"): DecodedFile => ({
  kind: "text",
  ...disk(text, bom, eol),
})

/** Applies events in order from `start`. */
const run = (start: DocumentState, ...events: DocumentEvent[]) => events.reduce(transition, start)

const loaded = (text: string, bom = false, eol: LineEnding = "\n") =>
  run({ status: "loading" }, { type: "loaded", file: file(text, bom, eol) })

const type = (text: string): DocumentEvent => ({ type: "edit", text, undone: false })
const undo = (text: string): DocumentEvent => ({ type: "edit", text, undone: true })
const save: DocumentEvent = { type: "save", eol: "\n" }

describe("loading", () => {
  test("opens a text file clean", () => {
    expect(loaded("a", true, "\r\n")).toEqual({ status: "clean", disk: disk("a", true, "\r\n") })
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
    const missing = run({ status: "loading" }, { type: "loaded", file: null })
    expect(missing).toEqual({ status: "missing", base: null, draft: null })
    expect(editorText(missing)).toBeNull()
    expect(transition(missing, type("x"))).toBe(missing)

    expect(run({ status: "loading" }, { type: "tooLarge" })).toEqual({ status: "large" })
    expect(run({ status: "loading" }, { type: "failed", message: "offline" })).toEqual({
      status: "error",
      message: "offline",
    })
  })

  test("ignores a late read once loaded", () => {
    const state = loaded("a")
    expect(transition(state, { type: "loaded", file: file("b") })).toBe(state)
  })

  test("revert drops the draft", () => {
    const state = run(loaded("a"), type("b"), { type: "reverted", file: file("c"), text: "b" })
    expect(state).toEqual(loaded("c"))
  })

  test("revert of a file found gone keeps its last text", () => {
    const gone = { status: "missing" as const, base: disk("a"), draft: null }
    const revert: DocumentEvent = { type: "reverted", file: null, text: "b" }

    expect(run(loaded("a"), type("b"), revert)).toEqual(gone)
    expect(run(gone, type("b"), revert)).toEqual(gone)
    // The text seen last, not the one editing started from.
    const diverged = run(loaded("a"), type("b"), { type: "diskChanged", file: file("c") })
    expect(run(diverged, revert)).toEqual({ ...gone, base: disk("c") })
  })

  test("revert keeps text typed while the file was read", () => {
    const state = run(loaded("a"), type("bc"))
    expect(transition(state, { type: "reverted", file: file("d"), text: "b" })).toBe(state)
  })
})

describe("restoring a draft", () => {
  const restore = (found: DecodedFile | null, draft: string, hash: string | null) =>
    run({ status: "loading" }, { type: "loaded", file: found, draft: { text: draft, hash } })

  test("over the file it started from, the document is modified", () => {
    const base = disk("a", true, "\r\n")
    expect(restore(file("a", true, "\r\n"), "ab", base.hash)).toEqual({ status: "modified", disk: base, draft: "ab" })
  })

  test("a draft with the file's own text is still modified, as in VS Code", () => {
    expect(isModified(restore(file("a"), "a", disk("a").hash))).toBe(true)
  })

  test("over a file changed since, the document diverges from an unknown base", () => {
    expect(restore(file("b"), "ab", disk("a").hash)).toEqual({
      status: "diverged",
      base: null,
      disk: file("b"),
      draft: "ab",
    })
    expect(restore({ kind: "binary" }, "ab", disk("a").hash)).toMatchObject({ status: "diverged", draft: "ab" })
    expect(restore(file("a"), "ab", null)).toMatchObject({ status: "diverged", base: null })
  })

  test("over a deleted file, saving creates it again", () => {
    const missing = restore(null, "ab", disk("a").hash)
    expect(missing).toEqual({ status: "missing", base: null, draft: "ab" })
    expect(transition(missing, save)).toMatchObject({ status: "saving", writing: { text: "ab", bom: false } })
  })

  test("undo cannot drop a restored draft whose base is unknown", () => {
    expect(isModified(transition(restore(file("b"), "ab", null), undo("b")))).toBe(true)
  })
})

describe("editing", () => {
  test("is modified until undone back to the saved version", () => {
    const modified = run(loaded("a"), type("ab"))
    expect(modified).toEqual({ status: "modified", disk: disk("a"), draft: "ab" })
    expect(isModified(modified)).toBe(true)
    expect(editorText(modified)).toBe("ab")

    const back = transition(modified, undo("a"))
    expect(back).toEqual(loaded("a"))
    expect(isModified(back)).toBe(false)
  })

  test("typing the saved text again keeps the document modified, as in VS Code", () => {
    expect(run(loaded("a"), type("ab"), type("a"))).toEqual({ status: "modified", disk: disk("a"), draft: "a" })
  })

  test("an undo that does not reach the saved text keeps the edits", () => {
    const state = run(loaded("a"), type("ab"), undo("abc"))
    expect(state).toEqual({ status: "modified", disk: disk("a"), draft: "abc" })
    expect(run(loaded("a"), undo("b"))).toEqual({ status: "modified", disk: disk("a"), draft: "b" })

    const diverged = run(loaded("a"), type("b"), { type: "diskChanged", file: file("c") })
    expect(transition(diverged, undo("x"))).toMatchObject({ status: "diverged", draft: "x" })

    const missing = run(loaded("a"), type("b"), { type: "diskChanged", file: null })
    expect(transition(missing, undo("x"))).toMatchObject({ status: "missing", draft: "x" })
    expect(transition(missing, undo("a"))).toEqual({ status: "missing", base: disk("a"), draft: null })
  })

  test("discard takes the disk", () => {
    expect(run(loaded("a"), type("b"), { type: "discard" })).toEqual(loaded("a"))
  })

  test("ignores edits of read-only documents", () => {
    const state: DocumentState = { status: "readonly", reason: "utf-16", text: "a" }
    expect(transition(state, type("b"))).toBe(state)
  })
})

describe("changes on disk", () => {
  test("a clean document follows the disk", () => {
    expect(run(loaded("a"), { type: "diskChanged", file: file("b") })).toEqual(loaded("b"))
  })

  test("a change of line endings alone counts as a change", () => {
    expect(run(loaded("a\n"), { type: "diskChanged", file: file("a\n", false, "\r\n") })).toEqual(
      loaded("a\n", false, "\r\n"),
    )
  })

  test("a change of line endings that keeps the majority still counts", () => {
    // Same LF text and same prevailing ending, other bytes: one line switched from CRLF to LF.
    const switched: DecodedFile = { kind: "text", ...disk("a\nb\nc\n", false, "\r\n"), hash: "other" }
    const state = run(loaded("a\nb\nc\n", false, "\r\n"), type("x"), { type: "diskChanged", file: switched })
    expect(state).toMatchObject({ status: "diverged", disk: switched })

    const clean = run(loaded("a\nb\nc\n", false, "\r\n"), { type: "diskChanged", file: switched })
    expect(clean).toEqual({ status: "clean", disk: { text: "a\nb\nc\n", bom: false, eol: "\r\n", hash: "other" } })
  })

  test("a read-only file seen again unchanged keeps the state", () => {
    const binary = run({ status: "loading" }, { type: "loaded", file: { kind: "binary" } })
    expect(transition(binary, { type: "diskChanged", file: { kind: "binary" } })).toBe(binary)

    const utf16: DecodedFile = { kind: "readonly", text: "a", reason: "utf-16" }
    const readonly = run({ status: "loading" }, { type: "loaded", file: utf16 })
    expect(transition(readonly, { type: "diskChanged", file: { ...utf16 } })).toBe(readonly)
    expect(transition(readonly, { type: "diskChanged", file: { ...utf16, text: "b" } })).not.toBe(readonly)
    expect(transition(readonly, { type: "diskChanged", file: file("a") })).toEqual(loaded("a"))
  })

  test("the same change seen twice keeps the state", () => {
    const state = run(loaded("a"), type("b"), { type: "diskChanged", file: file("c") })
    expect(transition(state, { type: "diskChanged", file: file("c") })).toBe(state)
    expect(transition(state, { type: "diskChanged", file: file("d") })).not.toBe(state)
  })

  test("an edited document keeps its text", () => {
    const state = run(loaded("a"), type("b"), { type: "diskChanged", file: file("c") })
    expect(state).toEqual({ status: "diverged", base: disk("a"), disk: file("c"), draft: "b" })
    expect(editorText(state)).toBe("b")
  })

  test("the disk reaching the draft's text leaves it modified, as in VS Code", () => {
    const state = run(loaded("a"), type("b"), { type: "diskChanged", file: file("b") })
    expect(state).toMatchObject({ status: "diverged", draft: "b" })
  })

  test("a change back to the base returns to modified", () => {
    const state = run(
      loaded("a"),
      type("b"),
      { type: "diskChanged", file: file("c") },
      { type: "diskChanged", file: file("a") },
    )
    expect(state).toEqual({ status: "modified", disk: disk("a"), draft: "b" })
  })

  test("undoing all edits in a conflict follows the new disk", () => {
    const state = run(loaded("a"), type("b"), { type: "diskChanged", file: file("c") }, undo("a"))
    expect(state).toEqual(loaded("c"))
  })

  test("discard in a conflict takes the new disk", () => {
    const state = run(loaded("a"), type("b"), { type: "diskChanged", file: file("c") }, { type: "discard" })
    expect(state).toEqual(loaded("c"))
  })

  test("a deleted file without edits keeps its text", () => {
    const state = run(loaded("a"), { type: "diskChanged", file: null })
    expect(state).toEqual({ status: "missing", base: disk("a"), draft: null })
    expect(editorText(state)).toBe("a")
    expect(isModified(state)).toBe(false)
    expect(transition(state, save)).toBe(state)
  })

  test("editing a deleted file makes a draft that saving writes back without asking", () => {
    const state = run(loaded("a", true, "\r\n"), { type: "diskChanged", file: null }, type("b"))
    expect(state).toEqual({ status: "missing", base: disk("a", true, "\r\n"), draft: "b" })
    expect(transition(state, undo("a"))).toEqual({ status: "missing", base: disk("a", true, "\r\n"), draft: null })

    const saving = transition(state, save)
    expect(saving).toMatchObject({ status: "saving", writing: disk("b", true, "\r\n") })
    expect(transition(saving, { type: "saved" })).toEqual(loaded("b", true, "\r\n"))
  })

  test("a deleted file with edits keeps the draft", () => {
    const missing = run(loaded("a"), type("b"), { type: "diskChanged", file: null })
    expect(missing).toEqual({ status: "missing", base: disk("a"), draft: "b" })
    expect(editorText(missing)).toBe("b")
  })

  test("discarding the edits of a deleted file shows its last text, as Revert in VS Code", () => {
    const missing = run(loaded("a"), type("b"), { type: "diskChanged", file: null }, { type: "discard" })
    expect(missing).toEqual({ status: "missing", base: disk("a"), draft: null })
    expect(editorText(missing)).toBe("a")
    expect(isModified(missing)).toBe(false)
  })

  test("a file that comes back is compared with the base", () => {
    const missing = run(loaded("a"), type("b"), { type: "diskChanged", file: null })
    expect(transition(missing, { type: "diskChanged", file: file("a") })).toMatchObject({ status: "modified" })
    expect(transition(missing, { type: "diskChanged", file: file("c") })).toMatchObject({ status: "diverged" })

    const gone = run(loaded("a"), { type: "diskChanged", file: null }, { type: "diskChanged", file: file("c") })
    expect(gone).toEqual(loaded("c"))
  })

  test("a file that turns binary under edits diverges, and discard opens it read-only", () => {
    const state = run(loaded("a"), type("b"), { type: "diskChanged", file: { kind: "binary" } })
    expect(state).toMatchObject({ status: "diverged", disk: { kind: "binary" } })
    expect(transition(state, { type: "discard" })).toEqual({ status: "readonly", reason: "binary", text: null })
  })
})

describe("saving", () => {
  const modified = run(loaded("a", true, "\r\n"), type("b"))

  test("writes the draft with the file's BOM and line ending", () => {
    const saving = transition(modified, save)
    expect(saving).toMatchObject({ status: "saving", previous: modified, writing: disk("b", true, "\r\n") })
    expect(isModified(saving)).toBe(true)
    expect(transition(saving, { type: "saved" })).toEqual(loaded("b", true, "\r\n"))
  })

  test("does nothing without a draft", () => {
    const clean = loaded("a")
    expect(transition(clean, save)).toBe(clean)
  })

  test("a file that never existed is written with the given line ending", () => {
    const restored: DocumentState = { status: "missing", base: null, draft: "x" }
    expect(transition(restored, { type: "save", eol: "\r\n" })).toMatchObject({
      writing: { text: "x", bom: false, eol: "\r\n" },
    })
  })

  test("edits made while writing stay modified", () => {
    expect(run(modified, save, type("bc"), { type: "saved" })).toEqual({
      status: "modified",
      disk: disk("b", true, "\r\n"),
      draft: "bc",
    })
  })

  test("edits undone back to the written text while writing leave no draft", () => {
    expect(run(modified, save, type("bc"), undo("b"), { type: "saved" })).toEqual(loaded("b", true, "\r\n"))
  })

  test("a failed save after undoing every edit leaves the document clean", () => {
    const state = run(modified, save, undo("a"), { type: "saveFailed", message: "x" })
    expect(state).toEqual(loaded("a", true, "\r\n"))
  })

  test("a failed save after undoing in a conflict takes the new disk", () => {
    const state = run(
      modified,
      { type: "diskChanged", file: file("c") },
      save,
      undo("a"),
      { type: "saveFailed", message: "x" },
    )
    expect(state).toEqual(loaded("c"))
  })

  test("revert waits for the write", () => {
    const saving = transition(modified, save)
    expect(transition(saving, { type: "load" })).toBe(saving)
  })

  test("a failed save keeps the draft and the reason until a save succeeds", () => {
    const failed = run(modified, save, type("bc"), { type: "saveFailed", message: "x" })
    expect(failed).toEqual({ status: "modified", disk: disk("a", true, "\r\n"), draft: "bc", error: "x" })

    const edited = transition(failed, type("bcd"))
    expect(edited).toMatchObject({ error: "x" })
    expect(run(edited, save, { type: "saved" })).toEqual(loaded("bcd", true, "\r\n"))
  })

  test("overwrite in a conflict writes the draft", () => {
    const state = run(
      modified,
      { type: "diskChanged", file: file("c") },
      save,
      { type: "diskChanged", file: file("b", true, "\r\n") },
      { type: "saved" },
    )
    expect(state).toEqual(loaded("b", true, "\r\n"))
  })

  test("a change seen while writing applies if the write fails", () => {
    const state = run(modified, save, { type: "diskChanged", file: null }, { type: "saveFailed", message: "x" })
    expect(state).toEqual({ status: "missing", base: disk("a", true, "\r\n"), draft: "b", error: "x" })
  })

  test("a second save waits for the first", () => {
    const saving = transition(modified, save)
    expect(transition(saving, save)).toBe(saving)
  })
})
