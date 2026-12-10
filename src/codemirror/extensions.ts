import { defaultKeymap, historyKeymap, indentLess, indentMore } from "@codemirror/commands"
import { bracketMatching, indentOnInput, indentUnit } from "@codemirror/language"
import { highlightSelectionMatches, search, searchKeymap } from "@codemirror/search"
import { Compartment, countColumn, EditorSelection, EditorState, type Extension } from "@codemirror/state"
import {
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  type Command,
  type ViewUpdate,
} from "@codemirror/view"
import type { Indent } from "../core/indent"
import { languageFor } from "./languages"
import { editorTheme } from "./theme"
import { versionedHistory } from "./version"

export type EditorOptions = {
  /** The file's path, which picks the highlighting. */
  path: string
  indent: Indent
  readOnly: boolean
  dark: boolean
  /** The editor's accessible name. */
  label: string
  /** Every update of the view the state is shown in. */
  onUpdate: (update: ViewUpdate) => void
}

const readOnly = new Compartment()
const appearance = new Compartment()

/** Everything the editor of one file has. */
export function editorExtensions(options: EditorOptions): Extension {
  return [
    versionedHistory(),
    lineNumbers(),
    highlightActiveLineGutter(),
    highlightActiveLine(),
    drawSelection(),
    bracketMatching(),
    indentOnInput(),
    highlightSelectionMatches(),
    search({ top: true }),
    EditorView.lineWrapping,
    EditorState.tabSize.of(options.indent.tabSize),
    indentUnit.of(options.indent.unit),
    languageFor(options.path),
    keymap.of([
      { key: "Tab", run: insertIndent, shift: indentLess },
      // Before Escape below: Escape first closes the search panel.
      ...searchKeymap,
      { key: "Escape", run: blur },
      ...historyKeymap,
      ...defaultKeymap,
    ]),
    readOnly.of(readOnlyExtension(options.readOnly)),
    appearance.of(editorTheme(options.dark)),
    EditorView.contentAttributes.of({ "aria-label": options.label }),
    EditorView.updateListener.of(options.onUpdate),
  ]
}

/** Makes the text read-only or editable again. */
export function setReadOnly(state: EditorState, value: boolean) {
  return state.readOnly === value ? undefined : readOnly.reconfigure(readOnlyExtension(value))
}

/** Follows the app's light or dark mode. */
export function setDark(dark: boolean) {
  return appearance.reconfigure(editorTheme(dark))
}

function readOnlyExtension(value: boolean): Extension {
  return value ? EditorState.readOnly.of(true) : []
}

/**
 * `Tab` as in VS Code: indents the selected lines, or inserts indentation at the cursor, up to the next tab stop
 * when indenting with spaces. Takes focus no further; `Escape` leaves the editor.
 */
const insertIndent: Command = (view) => {
  const { state } = view
  if (state.readOnly) return false
  if (state.selection.ranges.some((range) => !range.empty)) return indentMore(view)

  const unit = state.facet(indentUnit)
  view.dispatch(
    state.changeByRange((range) => {
      let insert = unit
      if (unit !== "\t") {
        const line = state.doc.lineAt(range.head)
        const column = countColumn(line.text.slice(0, range.head - line.from), state.tabSize)
        insert = " ".repeat(unit.length - (column % unit.length))
      }
      return { changes: { from: range.head, insert }, range: EditorSelection.cursor(range.head + insert.length) }
    }),
    { scrollIntoView: true, userEvent: "input.indent" },
  )
  return true
}

const blur: Command = (view) => {
  view.contentDOM.blur()
  return true
}
