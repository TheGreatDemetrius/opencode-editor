import { describe, expect, test } from "bun:test"
import { redo, undo } from "@codemirror/commands"
import { EditorState, type TransactionSpec } from "@codemirror/state"
import { currentVersion, isSavedVersion, setSaved, setWriting, versionedHistory, writingVersion } from "./version"

/** A small editor without a view: typed changes join in the history as they would in quick typing. */
function editor(text = "") {
  let state = EditorState.create({ doc: text, extensions: versionedHistory() })
  const dispatch = (spec: TransactionSpec) => {
    state = state.update(spec).state
  }
  const command = (run: typeof undo) => run({ state, dispatch: (tr) => (state = tr.state) })

  return {
    get state() {
      return state
    },
    type(insert: string) {
      dispatch({ changes: { from: state.doc.length, insert }, userEvent: "input.type" })
    },
    erase() {
      dispatch({ changes: { from: state.doc.length - 1, to: state.doc.length }, userEvent: "delete.backward" })
    },
    save() {
      dispatch({ effects: setSaved(currentVersion(state)) })
    },
    undo: () => command(undo),
    redo: () => command(redo),
    text: () => state.doc.toString(),
  }
}

describe("saved version", () => {
  test("a new text is saved", () => {
    expect(isSavedVersion(editor("a").state)).toBe(true)
  })

  test("undo back to the saved text is the saved version, and redo leaves it", () => {
    const e = editor("a")
    e.type("b")
    e.type("c")
    expect(isSavedVersion(e.state)).toBe(false)

    e.undo()
    expect(e.text()).toBe("a")
    expect(isSavedVersion(e.state)).toBe(true)

    e.redo()
    expect(e.text()).toBe("abc")
    expect(isSavedVersion(e.state)).toBe(false)
  })

  test("typing the saved text again is not the saved version", () => {
    const e = editor("a")
    e.type("b")
    e.erase()
    expect(e.text()).toBe("a")
    expect(isSavedVersion(e.state)).toBe(false)
  })

  test("a save in the middle of typing is an undo stop", () => {
    const e = editor()
    e.type("a")
    e.type("b")
    e.save()
    e.type("c")
    e.type("d")

    e.undo()
    expect(e.text()).toBe("ab")
    expect(isSavedVersion(e.state)).toBe(true)

    e.undo()
    expect(e.text()).toBe("")
    expect(isSavedVersion(e.state)).toBe(false)

    e.redo()
    expect(e.text()).toBe("ab")
    expect(isSavedVersion(e.state)).toBe(true)
  })

  test("the saved version is lost once undo goes below it and the text changes", () => {
    const e = editor()
    e.type("a")
    e.save()
    e.undo()
    e.type("b")
    expect(e.redo()).toBe(false)
    e.undo()
    expect(e.text()).toBe("")
    expect(isSavedVersion(e.state)).toBe(false)
  })

  test("a version being written is an undo stop too", () => {
    const e = editor()
    e.type("a")
    const marked = e.state.update({ effects: setWriting(currentVersion(e.state)) }).state
    expect(writingVersion(marked)).toBe(currentVersion(marked))

    let state = marked.update({ changes: { from: 1, insert: "b" }, userEvent: "input.type" }).state
    undo({ state, dispatch: (tr) => (state = tr.state) })
    expect(state.doc.toString()).toBe("a")
    expect(currentVersion(state)).toBe(writingVersion(marked)!)
  })

  test("no mark means no saved version", () => {
    const state = editor("a").state.update({ effects: setSaved(null) }).state
    expect(isSavedVersion(state)).toBe(false)
  })
})
