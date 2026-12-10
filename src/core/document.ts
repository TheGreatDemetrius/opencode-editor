import type { DecodedFile, ReadonlyReason } from "./text"

/** An editable file as read from disk: UTF-8 text with its own line endings, and whether it had a BOM. */
export type DiskFile = { text: string; bom: boolean }

/**
 * The state of one document. `draft` is the edited text, with the file's line endings; it exists only while it
 * differs from the disk. `error` is why the last save failed; it stays until a save succeeds.
 */
export type DocumentState =
  /** Being read. */
  | { status: "loading" }
  /** Too large to open without asking. */
  | { status: "large"; size: number }
  /** Shown but not editable; binary files have no text. */
  | { status: "readonly"; reason: ReadonlyReason | "binary"; text: string | null }
  /** Could not be read, for example because the server is unavailable. */
  | { status: "error"; message: string }
  /** Same as on disk. */
  | { status: "clean"; disk: DiskFile }
  /** Edited; the disk is still as when editing started. */
  | { status: "modified"; disk: DiskFile; draft: string; error?: string }
  /**
   * Edited, and the file changed on disk since: `base` is the file editing started from (null when unknown),
   * `disk` is the file now.
   */
  | { status: "diverged"; base: DiskFile | null; disk: DecodedFile; draft: string; error?: string }
  /** The file is gone. Without a draft there is nothing to show; with one, saving creates the file again. */
  | { status: "missing"; base: DiskFile | null; draft: string | null; error?: string }
  /**
   * Being written. `previous` is the state the save started from, kept up to date with edits; `changed` is the
   * last change seen on disk meanwhile, which applies only if the save fails.
   */
  | { status: "saving"; previous: Edited; writing: DiskFile; changed?: DecodedFile | null }

export type DocumentStatus = DocumentState["status"]

/** A state with a draft that can be saved. */
export type Edited = Extract<DocumentState, { status: "modified" | "diverged" }> | MissingDraft

type MissingDraft = Extract<DocumentState, { status: "missing" }> & { draft: string }

export type DocumentEvent =
  /** Reading started: opening, or **Reload** (which drops the draft). */
  | { type: "load" }
  /** The file was read; null when it does not exist. Applies only while loading. */
  | { type: "loaded"; file: DecodedFile | null }
  | { type: "tooLarge"; size: number }
  /** Reading failed. */
  | { type: "failed"; message: string }
  /** The editor text changed, with the file's line endings. */
  | { type: "edit"; text: string }
  /** The file changed on disk or was deleted (null). */
  | { type: "diskChanged"; file: DecodedFile | null }
  /** Drops the draft and takes the file from disk. */
  | { type: "discard" }
  /** Starts writing the draft. The caller checks for conflicts first. */
  | { type: "save" }
  | { type: "saved" }
  | { type: "saveFailed"; message: string }

/** The next state. Returns `state` itself when the event does not apply to it. */
export function transition(state: DocumentState, event: DocumentEvent): DocumentState {
  switch (event.type) {
    case "load":
      return state.status === "loading" ? state : { status: "loading" }

    case "loaded":
      if (state.status !== "loading") return state
      return event.file ? fromFile(event.file) : { status: "missing", base: null, draft: null }

    case "tooLarge":
      return state.status === "loading" ? { status: "large", size: event.size } : state

    case "failed":
      return state.status === "loading" ? { status: "error", message: event.message } : state

    case "edit":
      return edit(state, event.text)

    case "diskChanged":
      return diskChanged(state, event.file)

    case "discard":
      switch (state.status) {
        case "modified":
          return { status: "clean", disk: state.disk }
        case "diverged":
          return fromFile(state.disk)
        case "missing":
          return state.draft === null ? state : { status: "missing", base: state.base, draft: null }
        default:
          return state
      }

    case "save": {
      if (!isEdited(state)) return state
      const { error: _, ...previous } = state
      return { status: "saving", previous, writing: { text: state.draft, bom: bomOf(state) } }
    }

    case "saved": {
      if (state.status !== "saving") return state
      const { draft } = state.previous
      // Edits made while writing stay as a draft over the written file.
      return draft === state.writing.text
        ? { status: "clean", disk: state.writing }
        : { status: "modified", disk: state.writing, draft }
    }

    case "saveFailed": {
      if (state.status !== "saving") return state
      const failed: DocumentState = { ...state.previous, error: event.message }
      return state.changed === undefined ? failed : diskChanged(failed, state.changed)
    }
  }
}

/** The text the editor shows, or null when there is none. */
export function editorText(state: DocumentState): string | null {
  switch (state.status) {
    case "clean":
      return state.disk.text
    case "modified":
    case "diverged":
    case "missing":
      return state.draft
    case "saving":
      return state.previous.draft
    case "readonly":
      return state.text
    default:
      return null
  }
}

/** Whether the document has unsaved edits. */
export function isModified(state: DocumentState): boolean {
  return isEdited(state) || state.status === "saving"
}

function isEdited(state: DocumentState): state is Edited {
  return (
    state.status === "modified" || state.status === "diverged" || (state.status === "missing" && state.draft !== null)
  )
}

function fromFile(file: DecodedFile): DocumentState {
  switch (file.kind) {
    case "text":
      return { status: "clean", disk: { text: file.text, bom: file.bom } }
    case "readonly":
      return { status: "readonly", reason: file.reason, text: file.text }
    case "binary":
      return { status: "readonly", reason: "binary", text: null }
  }
}

function edit(state: DocumentState, text: string): DocumentState {
  switch (state.status) {
    case "clean":
      return text === state.disk.text ? state : { status: "modified", disk: state.disk, draft: text }
    case "modified":
      if (text === state.disk.text) return { status: "clean", disk: state.disk }
      return text === state.draft ? state : { ...state, draft: text }
    case "diverged":
      if (state.disk.kind === "text" && text === state.disk.text) return fromFile(state.disk)
      return text === state.draft ? state : { ...state, draft: text }
    case "missing":
      // Without a draft the editor shows no text to edit.
      return state.draft === null || text === state.draft ? state : { ...state, draft: text }
    case "saving":
      return text === state.previous.draft ? state : { ...state, previous: { ...state.previous, draft: text } }
    default:
      return state
  }
}

function diskChanged(state: DocumentState, file: DecodedFile | null): DocumentState {
  switch (state.status) {
    case "clean":
      if (!file) return { status: "missing", base: state.disk, draft: null }
      return sameFile(file, state.disk) ? state : fromFile(file)
    case "readonly":
      return file ? fromFile(file) : { status: "missing", base: null, draft: null }
    case "modified":
      return rebase(state, state.disk, file, state.draft)
    case "diverged":
    case "missing":
      if (state.draft === null) return file ? fromFile(file) : state
      return rebase(state, state.base, file, state.draft)
    case "saving":
      return { ...state, changed: file }
    default:
      return state
  }
}

/** Places a draft over the file now on disk, relative to the file editing started from. */
function rebase(
  state: Extract<DocumentState, { status: "modified" | "diverged" | "missing" }>,
  base: DiskFile | null,
  file: DecodedFile | null,
  draft: string,
): DocumentState {
  const { error } = state
  const extra = error === undefined ? {} : { error }

  if (!file) {
    return state.status === "missing" ? state : { status: "missing", base, draft, ...extra }
  }
  if (file.kind === "text" && file.text === draft) return fromFile(file)
  if (base && sameFile(file, base)) {
    return state.status === "modified" ? state : { status: "modified", disk: base, draft, ...extra }
  }
  if (state.status === "diverged" && state.disk === file) return state

  return { status: "diverged", base, disk: file, draft, ...extra }
}

function sameFile(file: DecodedFile, disk: DiskFile) {
  return file.kind === "text" && file.text === disk.text && file.bom === disk.bom
}

function bomOf(state: Edited) {
  if (state.status === "modified") return state.disk.bom
  if (state.base) return state.base.bom
  return state.status === "diverged" && state.disk.kind === "text" ? state.disk.bom : false
}
