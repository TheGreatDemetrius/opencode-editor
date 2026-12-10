/** Keyboard highlight of the filter's flat result list. */

/** The row the list highlights: the explicit pick while it is still listed, else the first result. */
export function highlightedFile(files: readonly string[], explicit: string | undefined): string | undefined {
  return explicit !== undefined && files.includes(explicit) ? explicit : files[0]
}

/**
 * The row one step from `current` in a list, kept within it. Without a current row the first step takes the first row
 * downward and the last row upward.
 */
export function stepFile(files: readonly string[], current: string | undefined, delta: number): string | undefined {
  if (files.length === 0) return undefined
  const index = current === undefined ? -1 : files.indexOf(current)
  const start = index === -1 ? (delta > 0 ? 0 : files.length - 1) : index + delta
  return files[Math.max(0, Math.min(files.length - 1, start))]
}
