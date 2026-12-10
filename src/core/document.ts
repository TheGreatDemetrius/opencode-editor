import { encodeFile, fingerprint, type DecodedFile, type LineEnding, type ReadonlyReason } from "./text"

/**
 * An editable file as read from disk or written: its text with LF line breaks, how to write it back, and the
 * fingerprint of its bytes.
 */
export type DiskFile = { text: string; bom: boolean; eol: LineEnding; hash: string }

/**
 * The state of one document, after VS Code's text file model. `draft` is the edited text (LF line breaks); it exists
 * while the document is modified, that is until it is saved, reverted, or undone back to the saved version. `error`
 * is why the last save failed; it stays until a save succeeds.
 */
export type DocumentState =
  /** Being read. */
  | { status: "loading" }
  /** Too large to open without asking. */
  /** Over the size limit: opens only when asked. */
  | { status: "large" }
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
   * `disk` is the file now. Not shown until **Save**, which then asks.
   */
  | { status: "diverged"; base: DiskFile | null; disk: DecodedFile; draft: string; error?: string }
  /**
   * The file is gone. Its last text stays visible (`base`, null when it never existed); with a draft, saving
   * creates the file again.
   */
  | { status: "missing"; base: DiskFile | null; draft: string | null; error?: string }
  /**
   * Being written. `previous` is the state the save started from, kept up to date with edits; `changed` is the
   * last change seen on disk meanwhile, which applies only if the save fails. Whether the text changed meanwhile is
   * told by comparing it with what is written, not by a flag.
   */
  | { status: "saving"; previous: Edited; writing: DiskFile; changed?: DecodedFile | null }

export type DocumentStatus = DocumentState["status"]

/**
 * A draft kept between restarts: the edited text (LF line breaks) and the fingerprint of the file editing started
 * from, null when unknown, to tell whether that file changed meanwhile.
 */
export type SavedDraft = { text: string; hash: string | null }

/** A state with a draft that can be saved. */
export type Edited = Extract<DocumentState, { status: "modified" | "diverged" }> | MissingDraft

type MissingDraft = Extract<DocumentState, { status: "missing" }> & { draft: string }

export type DocumentEvent =
  /** Reading started to open the document, or to open it again. Waits for a write in progress: ignored. */
  | { type: "load" }
  /**
   * The file was read; null when it does not exist. Applies only while loading. `draft` is a draft kept from before a
   * restart: the document opens modified with it, and diverged if the file is no longer the one it started from.
   */
  | { type: "loaded"; file: DecodedFile | null; draft?: SavedDraft }
  /** The file is over the size limit; its exact size is not known. Applies only while loading. */
  | { type: "tooLarge" }
  /** Reading failed. */
  | { type: "failed"; message: string }
  /**
   * The file was read for **Revert**: drops the draft and takes the file; null when it does not exist, "large" when
   * it is now over the size limit. `text` is the editor text when the read started: text typed since is kept, and
   * the event does not apply. A read that fails sends nothing, so the draft stays.
   */
  | { type: "reverted"; file: DecodedFile | null | "large"; text: string | null }
  /**
   * The editor text changed. `undone` is true when undo or redo brought it back to the saved version: as in VS
   * Code, the document is then no longer modified, while typing the same text again keeps it modified.
   */
  | { type: "edit"; text: string; undone: boolean }
  /** The file changed on disk or was deleted (null). */
  | { type: "diskChanged"; file: DecodedFile | null }
  /** Drops the draft and takes the file as last seen on disk (**Revert** in the conflict dialog). */
  | { type: "discard" }
  /**
   * Starts writing the draft. The caller checks for conflicts first. `eol` is used when the file's own line ending
   * is unknown (a file that never existed).
   */
  | { type: "save"; eol: LineEnding }
  | { type: "saved" }
  | { type: "saveFailed"; message: string }

/** The next state. Returns `state` itself when the event does not apply to it. */
export function transition(state: DocumentState, event: DocumentEvent): DocumentState {
  switch (event.type) {
    case "load":
      // A read racing the write could show the file as it was before it.
      return state.status === "loading" || state.status === "saving" ? state : { status: "loading" }

    case "loaded":
      if (state.status !== "loading") return state
      if (event.draft) return withDraft(event.file, event.draft)
      return event.file ? fromFile(event.file) : { status: "missing", base: null, draft: null }

    case "tooLarge":
      return state.status === "loading" ? { status: "large" } : state

    case "failed":
      return state.status === "loading" ? { status: "error", message: event.message } : state

    case "reverted":
      if (state.status === "loading" || state.status === "saving" || editorText(state) !== event.text) return state
      if (event.file === "large") return { status: "large" }
      if (event.file) return fromFile(event.file)
      // As in VS Code, a file found gone keeps its last text.
      return { status: "missing", base: lastDisk(state), draft: null }

    case "edit":
      return edit(state, event.text, event.undone)

    case "diskChanged":
      return diskChanged(state, event.file)

    case "discard":
      return state.status === "modified" || state.status === "diverged" || state.status === "missing"
        ? withoutDraft(state)
        : state

    case "save": {
      if (!isEdited(state)) return state
      const { error: _, ...previous } = state
      const { bom, eol } = formatOf(state, event.eol)
      const hash = fingerprint(encodeFile(state.draft, bom, eol))
      return { status: "saving", previous, writing: { text: state.draft, bom, eol, hash } }
    }

    case "saved": {
      if (state.status !== "saving") return state
      // Edits made while writing stay as a draft over the written file, unless they came back to its text.
      const { draft } = state.previous
      return draft === state.writing.text
        ? { status: "clean", disk: state.writing }
        : { status: "modified", disk: state.writing, draft }
    }

    case "saveFailed": {
      if (state.status !== "saving") return state
      const { previous } = state
      // Edits undone back to the saved text while writing leave nothing to save, so nothing failed.
      const failed: DocumentState =
        previous.draft === savedText(previous) ? withoutDraft(previous) : { ...previous, error: event.message }
      return state.changed === undefined ? failed : diskChanged(failed, state.changed)
    }
  }
}

/** The file's text as last seen on disk or, when what is there now has none to edit, as editing started from it. */
function lastDisk(state: DocumentState): DiskFile | null {
  switch (state.status) {
    case "clean":
    case "modified":
      return state.disk
    case "diverged": {
      if (state.disk.kind !== "text") return state.base
      const { text, bom, eol, hash } = state.disk
      return { text, bom, eol, hash }
    }
    case "missing":
      return state.base
    default:
      return null
  }
}

/** The text the editor shows (LF line breaks), or null when there is none. */
export function editorText(state: DocumentState): string | null {
  switch (state.status) {
    case "clean":
      return state.disk.text
    case "modified":
    case "diverged":
      return state.draft
    case "missing":
      return state.draft ?? state.base?.text ?? null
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
      return { status: "clean", disk: { text: file.text, bom: file.bom, eol: file.eol, hash: file.hash } }
    case "readonly":
      return { status: "readonly", reason: file.reason, text: file.text }
    case "binary":
      return { status: "readonly", reason: "binary", text: null }
  }
}

/**
 * A draft kept from before a restart over the file now on disk. As VS Code restores a backup, the document is
 * modified even when the draft has the file's text. Only the fingerprint of the file the draft started from is kept,
 * so over a changed file it is diverged with that file unknown.
 */
function withDraft(file: DecodedFile | null, draft: SavedDraft): DocumentState {
  if (!file) return { status: "missing", base: null, draft: draft.text }
  if (file.kind === "text" && file.hash === draft.hash) {
    const { text, bom, eol, hash } = file
    return { status: "modified", disk: { text, bom, eol, hash }, draft: draft.text }
  }
  return { status: "diverged", base: null, disk: file, draft: draft.text }
}

/**
 * Applies an editor change. `undone` is trusted only when the text is the saved text indeed: an editor that lost
 * track of its saved version must not drop edits that then have no draft.
 */
function edit(state: DocumentState, text: string, undone: boolean): DocumentState {
  switch (state.status) {
    case "clean":
      return undone && text === state.disk.text ? state : { status: "modified", disk: state.disk, draft: text }
    case "modified":
    case "diverged":
      if (undone && text === savedText(state)) return withoutDraft(state)
      return text === state.draft ? state : { ...state, draft: text }
    case "missing":
      // Without a draft and without a last text there is nothing to edit.
      if (state.draft === null && state.base === null) return state
      if (undone && text === savedText(state)) return state.draft === null ? state : withoutDraft(state)
      return text === state.draft ? state : { ...state, draft: text }
    case "saving":
      return text === state.previous.draft ? state : { ...state, previous: { ...state.previous, draft: text } }
    default:
      return state
  }
}

/** The text the editor holds as saved: the file editing started from, if known. */
function savedText(state: Extract<DocumentState, { status: "modified" | "diverged" | "missing" }>): string | null {
  return state.status === "modified" ? state.disk.text : (state.base?.text ?? null)
}

/**
 * The state once the draft is dropped (undone, or **Revert** in the conflict dialog): the disk as last seen. A
 * diverged document takes the new disk, as a clean document follows it.
 */
function withoutDraft(state: Extract<DocumentState, { status: "modified" | "diverged" | "missing" }>): DocumentState {
  switch (state.status) {
    case "modified":
      return { status: "clean", disk: state.disk }
    case "diverged":
      return fromFile(state.disk)
    case "missing":
      return state.draft === null ? state : { status: "missing", base: state.base, draft: null }
  }
}

function diskChanged(state: DocumentState, file: DecodedFile | null): DocumentState {
  switch (state.status) {
    case "clean":
      if (!file) return { status: "missing", base: state.disk, draft: null }
      return sameFile(file, state.disk) ? state : fromFile(file)
    case "readonly": {
      if (!file) return { status: "missing", base: null, draft: null }
      const same =
        file.kind === "binary"
          ? state.reason === "binary"
          : file.kind === "readonly" && file.reason === state.reason && file.text === state.text
      return same ? state : fromFile(file)
    }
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

/**
 * Places a draft over the file now on disk, relative to the file editing started from. As in VS Code, the draft
 * stays modified even if the disk now has the same text.
 */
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
  if (base && sameFile(file, base)) {
    return state.status === "modified" ? state : { status: "modified", disk: base, draft, ...extra }
  }
  if (state.status === "diverged" && sameDecoded(state.disk, file)) return state

  return { status: "diverged", base, disk: file, draft, ...extra }
}

/** Whether a file read from disk is the given file, down to its line endings. */
function sameFile(file: DecodedFile, disk: DiskFile) {
  return file.kind === "text" && file.hash === disk.hash
}

function sameDecoded(a: DecodedFile, b: DecodedFile) {
  switch (a.kind) {
    case "text":
      return b.kind === "text" && a.hash === b.hash
    case "readonly":
      return b.kind === "readonly" && a.reason === b.reason && a.text === b.text
    case "binary":
      return b.kind === "binary"
  }
}

/** How to write a draft: as the file it started from, else as the file now on disk, else plain UTF-8. */
function formatOf(state: Edited, eol: LineEnding): { bom: boolean; eol: LineEnding } {
  const file = state.status === "modified" ? state.disk : state.base
  if (file) return { bom: file.bom, eol: file.eol }
  if (state.status === "diverged" && state.disk.kind === "text") return { bom: state.disk.bom, eol: state.disk.eol }
  return { bom: false, eol }
}
