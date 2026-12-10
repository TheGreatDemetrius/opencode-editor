/**
 * Ids of the plugin's side panel tabs. A file tab's id holds the file's path relative to the workspace, so the host
 * can store and restore it; the start tab shows the file tree before a file is chosen.
 */

/** The tab the **Edit file** command opens while no file is chosen. */
export const START_TAB = "start"

const FILE = "file:"

export function fileTabId(path: string): string {
  return FILE + path
}

/** The path a file tab shows, or undefined for any other tab. */
export function tabPath(id: string): string | undefined {
  return id.startsWith(FILE) && id.length > FILE.length ? id.slice(FILE.length) : undefined
}

/** The last name of a path relative to the workspace. */
export function fileName(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1)
}
