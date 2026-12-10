import { lineEnding, type LineEnding } from "./text"

/**
 * The editor keeps one line ending for the whole text, so line endings of a file with mixed endings are restored
 * by comparing the edited lines with the text that was loaded:
 *
 * - an unchanged line keeps its ending;
 * - in a changed block the lines are paired from its end, so a line split with Enter or joined with Delete keeps
 *   the ending of the line that followed, as in Notepad++;
 * - any other line gets the ending of the first line of the loaded text.
 */
export function restoreLineEndings(original: string, edited: string): string {
  const before = splitLines(original)
  const after = splitLines(edited).lines
  const fallback = lineEnding(original)
  const endings: string[] = new Array(after.length - 1).fill(fallback)

  const endingOf = (line: number) => before.endings[line] ?? fallback
  for (const hunk of diffLines(before.lines, after)) {
    if (hunk.equal) {
      for (let i = 0; i < hunk.length; i++) endings[hunk.after + i] = endingOf(hunk.before + i)
      continue
    }
    const paired = Math.min(hunk.beforeLength, hunk.afterLength)
    for (let i = 1; i <= paired; i++) {
      endings[hunk.after + hunk.afterLength - i] = endingOf(hunk.before + hunk.beforeLength - i)
    }
  }

  let text = after[0] ?? ""
  for (let i = 1; i < after.length; i++) text += endings[i - 1]! + after[i]!

  return text
}

/** Lines of a text and the ending after each of them; the last line has none. */
export function splitLines(text: string): { lines: string[]; endings: LineEnding[] } {
  const lines: string[] = []
  const endings: LineEnding[] = []
  const pattern = /\r\n|\r|\n/g
  let start = 0

  for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
    lines.push(text.slice(start, match.index))
    endings.push(match[0] as LineEnding)
    start = match.index + match[0].length
  }
  lines.push(text.slice(start))

  return { lines, endings }
}

type Hunk =
  | { equal: true; before: number; after: number; length: number }
  | { equal: false; before: number; beforeLength: number; after: number; afterLength: number }

/** Beyond this many changed lines the middle of the text is treated as one changed block. */
const MAX_DIFF = 1000

/** Myers' diff of two line lists, as equal and changed runs in order. */
export function diffLines(a: readonly string[], b: readonly string[]): Hunk[] {
  let prefix = 0
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix++

  let suffix = 0
  while (
    suffix < a.length - prefix &&
    suffix < b.length - prefix &&
    a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
  ) {
    suffix++
  }

  const hunks: Hunk[] = []
  const push = (before: number, after: number, beforeLength: number, afterLength: number, equal: boolean) => {
    if (beforeLength === 0 && afterLength === 0) return
    const last = hunks[hunks.length - 1]
    if (last && last.equal === equal) {
      if (last.equal) last.length += beforeLength
      else {
        last.beforeLength += beforeLength
        last.afterLength += afterLength
      }
      return
    }
    hunks.push(
      equal ? { equal, before, after, length: beforeLength } : { equal, before, beforeLength, after, afterLength },
    )
  }

  push(0, 0, prefix, prefix, true)
  const middle = myers(a, b, prefix, a.length - suffix, prefix, b.length - suffix)
  if (middle) {
    for (const [x, y, dx, dy, equal] of middle) push(x, y, dx, dy, equal)
  } else {
    push(prefix, prefix, a.length - suffix - prefix, b.length - suffix - prefix, false)
  }
  push(a.length - suffix, b.length - suffix, suffix, suffix, true)

  return hunks
}

type Step = [before: number, after: number, beforeLength: number, afterLength: number, equal: boolean]

/** Steps turning a[aStart, aEnd) into b[bStart, bEnd), or undefined past MAX_DIFF edits. */
function myers(
  a: readonly string[],
  b: readonly string[],
  aStart: number,
  aEnd: number,
  bStart: number,
  bEnd: number,
): Step[] | undefined {
  const n = aEnd - aStart
  const m = bEnd - bStart
  const max = Math.min(n + m, MAX_DIFF)
  const offset = max + 1
  const v = new Int32Array(2 * max + 3)
  const trace: Int32Array[] = []

  let found = -1
  for (let d = 0; d <= max && found < 0; d++) {
    trace.push(v.slice())
    for (let k = -d; k <= d; k += 2) {
      let x =
        k === -d || (k !== d && v[offset + k - 1]! < v[offset + k + 1]!) ? v[offset + k + 1]! : v[offset + k - 1]! + 1
      let y = x - k
      while (x < n && y < m && a[aStart + x] === b[bStart + y]) {
        x++
        y++
      }
      v[offset + k] = x
      if (x >= n && y >= m) {
        found = d
        break
      }
    }
  }
  if (found < 0) return undefined

  // Walk back from the end, collecting single-line steps.
  const steps: Step[] = []
  let x = n
  let y = m
  for (let d = found; d > 0; d--) {
    const previous = trace[d]!
    const k = x - y
    const down = k === -d || (k !== d && previous[offset + k - 1]! < previous[offset + k + 1]!)
    const prevK = down ? k + 1 : k - 1
    const prevX = previous[offset + prevK]!
    const prevY = prevX - prevK
    while (x > prevX + (down ? 0 : 1) && y > prevY + (down ? 1 : 0)) {
      x--
      y--
      steps.push([aStart + x, bStart + y, 1, 1, true])
    }
    if (down) steps.push([aStart + prevX, bStart + prevY, 0, 1, false])
    else steps.push([aStart + prevX, bStart + prevY, 1, 0, false])
    x = prevX
    y = prevY
  }
  while (x > 0 && y > 0) {
    x--
    y--
    steps.push([aStart + x, bStart + y, 1, 1, true])
  }

  return steps.reverse()
}
