import { EditorState } from "@codemirror/state"
import { EditorView, type ViewUpdate } from "@codemirror/view"
import { createEffect, onCleanup, onMount, untrack } from "solid-js"
import { setDark, setReadOnly, editorExtensions } from "../codemirror/extensions"
import { currentVersion, isSavedVersion, setSaved, setWriting, writingVersion } from "../codemirror/version"
import { editorText, type DocumentState } from "../core/document"
import { detectIndent } from "../core/indent"
import type { ViewCache, ViewEntry } from "./view-cache"

export type EditorProps = {
  /** The document on screen. */
  docKey: string
  path: string
  /** The document's state; it has text. */
  state: DocumentState
  readOnly: boolean
  dark: boolean
  /** The CSS font family of the text. */
  font: string
  /** The text's accessible name. */
  label: string
  views: ViewCache
  /** The text changed; `undone` when undo or redo brought it back to the saved version. */
  onEdit: (key: string, text: string, undone: boolean) => void
}

/**
 * One CodeMirror view that shows the document of the selected tab. Each document keeps its own editor state in the
 * cache, so switching tabs keeps the cursor, scrolling and undo history. The document store holds the text: the view
 * reports edits to it and takes any other new text from it.
 */
export function Editor(props: EditorProps) {
  let host!: HTMLDivElement
  let view: EditorView | undefined
  /** The document the view shows. */
  let shown: string | undefined

  const create = (key: string, text: string) =>
    EditorState.create({
      doc: text,
      extensions: editorExtensions({
        path: props.path,
        indent: detectIndent(text),
        readOnly: props.readOnly,
        dark: props.dark,
        label: props.label,
        onUpdate: (update) => props.views.update(key, update),
      }),
    })

  const onUpdate = (key: string, update: ViewUpdate) => {
    if (key !== shown || !update.docChanged) return
    const text = update.state.doc.toString()
    const undone = isSavedVersion(update.state)
    const entry = props.views.get(key)
    if (entry) entry.synced = text
    // After the update: the store's answer may replace the editor state, which an update in progress does not allow.
    queueMicrotask(() => props.onEdit(key, text, undone))
  }

  /** Keeps the state of the document going off screen. */
  const stash = () => {
    const entry = shown === undefined ? undefined : props.views.get(shown)
    if (!entry || !view) return
    entry.state = view.state
    entry.scroll = view.scrollSnapshot()
  }

  const show = (key: string, state: DocumentState) => {
    stash()
    let entry = props.views.get(key)
    if (!entry) {
      const text = editorText(state) ?? ""
      entry = { state: create(key, text), synced: text, status: state.status }
      props.views.set(key, entry)
    }

    shown = key
    if (view) view.setState(entry.state)
    else view = new EditorView({ state: entry.state, parent: host })
    // The theme may have changed while the document was off screen.
    view.dispatch({ effects: [setDark(props.dark), ...(entry.scroll ? [entry.scroll] : [])] })
    sync(entry, state)
  }

  /** Takes new text and the save marks from the document's state. */
  const sync = (entry: ViewEntry, state: DocumentState) => {
    if (!view) return
    const text = editorText(state)
    if (text !== null && text !== entry.synced) {
      entry.synced = text
      if (text !== view.state.doc.toString()) replace(text)
    }

    const current = view.state
    const effects = []
    if (state.status === "saving" && entry.status !== "saving") effects.push(setWriting(currentVersion(current)))
    if (entry.status === "saving" && state.status !== "saving") {
      effects.push(setWriting(null))
      // Saved, with edits made meanwhile: the written version is the saved one.
      if (state.status === "modified" && state.error === undefined) effects.push(setSaved(writingVersion(current)))
    }
    if (state.status === "clean" && !isSavedVersion(current)) effects.push(setSaved(currentVersion(current)))
    const readOnly = setReadOnly(current, props.readOnly)
    if (readOnly) effects.push(readOnly)

    entry.status = state.status
    if (effects.length > 0) view.dispatch({ effects })
  }

  /** Shows text that did not come from the editor: a fresh state, with the cursor and scrolling kept where they can be. */
  const replace = (text: string) => {
    if (!view || shown === undefined) return
    const head = Math.min(view.state.selection.main.head, text.length)
    const scroll = view.scrollSnapshot()
    const next = create(shown, text)
    view.setState(next.update({ selection: { anchor: head } }).state)
    view.dispatch({ effects: scroll })
  }

  onMount(() => {
    onCleanup(props.views.listen(onUpdate, () => view?.focus()))

    createEffect(() => {
      const key = props.docKey
      const state = props.state
      untrack(() => {
        const entry = props.views.get(key)
        if (key !== shown || !entry || !view) show(key, state)
        else sync(entry, state)
      })
    })

    createEffect(() => {
      const dark = props.dark
      untrack(() => view?.dispatch({ effects: setDark(dark) }))
    })
  })

  onCleanup(() => {
    stash()
    view?.destroy()
    view = undefined
  })

  return <div ref={host} style={{ height: "100%", "min-height": 0, "--editor-font": props.font }} />
}
