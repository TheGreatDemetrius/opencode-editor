import { history, invertedEffects } from "@codemirror/commands"
import { StateEffect, StateField, type EditorState, type Extension } from "@codemirror/state"

/**
 * Tells when undo or redo brings the text back to the saved version, as `alternativeVersionId` does in VS Code.
 *
 * Every change gets a new version number, and the history keeps the number it replaced: undoing the change restores
 * that number, and redoing it restores the number again. Typing the saved text anew gives a new number, so it is not
 * the saved version. The history does not join a change to the change that made a marked version, so a mark stays
 * an undo stop.
 */

type Versions = {
  /** The version of the text now. */
  current: number
  /** The version saved on disk; null when none is. */
  saved: number | null
  /** The version being written, kept apart from editing that goes on meanwhile; null when nothing is written. */
  writing: number | null
}

let last = 0
const nextVersion = () => ++last

/** Restores a version: carried by the history's undo and redo transactions. */
const restore = StateEffect.define<number>()
const markSaved = StateEffect.define<number | null>()
const markWriting = StateEffect.define<number | null>()

const versions = StateField.define<Versions>({
  create() {
    const version = nextVersion()
    return { current: version, saved: version, writing: null }
  },
  update(value, tr) {
    let { current, saved, writing } = value
    let restored = false
    for (const effect of tr.effects) {
      if (effect.is(restore)) {
        current = effect.value
        restored = true
      } else if (effect.is(markSaved)) {
        saved = effect.value
      } else if (effect.is(markWriting)) {
        writing = effect.value
      }
    }
    if (tr.docChanged && !restored) current = nextVersion()

    return current === value.current && saved === value.saved && writing === value.writing
      ? value
      : { current, saved, writing }
  },
})

const isMarked = (state: EditorState) => {
  const { current, saved, writing } = state.field(versions)
  return current === saved || current === writing
}

/** The undo history with version tracking. The only `history()` a state may have: configurations combine. */
export function versionedHistory(): Extension {
  return [
    versions,
    invertedEffects.of((tr) => (tr.docChanged ? [restore.of(tr.startState.field(versions).current)] : [])),
    history({ joinToEvent: (tr, adjacent) => adjacent && !isMarked(tr.startState) }),
  ]
}

/** The version of the text now. */
export function currentVersion(state: EditorState): number {
  return state.field(versions).current
}

/** The version being written, if any. */
export function writingVersion(state: EditorState): number | null {
  return state.field(versions).writing
}

/** Whether the text is the saved version, as undo or redo left it. */
export function isSavedVersion(state: EditorState): boolean {
  return state.field(versions).current === state.field(versions).saved
}

/** Marks a version as saved on disk; null when no version of the history is. */
export function setSaved(version: number | null): StateEffect<number | null> {
  return markSaved.of(version)
}

/** Marks a version as being written, or nothing (null). */
export function setWriting(version: number | null): StateEffect<number | null> {
  return markWriting.of(version)
}
