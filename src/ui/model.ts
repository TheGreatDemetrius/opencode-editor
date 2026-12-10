import type { MountedSession } from "@opencode/plugin/gui"
import type { FileTarget } from "../app/files"
import type { DocumentState } from "../core/document"
import type { ViewCache } from "./view-cache"

/** What the panel's interface asks of the app adapter. The interface holds no document state of its own. */
export interface EditorModel {
  /** The file a tab shows; undefined for the start tab and for a path outside the workspace. */
  target(session: MountedSession, tabId: string): FileTarget | undefined
  /** A document's state. Reactive. */
  state(key: string): DocumentState | undefined
  /** Loads a document unless it is open. */
  open(target: FileTarget): void
  /** Opens a file the user picked, in the preview tab. */
  pick(session: MountedSession, path: string): void
  /** The editor text changed. */
  edit(session: MountedSession, target: FileTarget, text: string, undone: boolean): void
  save(key: string): void
  revert(target: FileTarget): void
  openLarge(key: string): void
  retry(key: string): void
  /** The document on screen, which **Save** (`Mod+S`) writes; undefined when none is. */
  shown(key: string | undefined): void
  /** The file the narrow layout shows in a session; undefined while it shows the tree. Reactive. */
  mobileFile(session: MountedSession): string | undefined
  setMobileFile(session: MountedSession, path: string | undefined): void
  /** Whether the narrow layout shows the tree over the session's file. Reactive. */
  mobileTree(session: MountedSession): boolean
  setMobileTree(session: MountedSession, open: boolean): void
  views: ViewCache
}
