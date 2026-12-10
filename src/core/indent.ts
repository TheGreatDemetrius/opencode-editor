/**
 * The indentation `Tab` inserts in a document, guessed from its text as VS Code guesses it, in a simpler way: tabs
 * when more lines start with a tab than with spaces, else the most common step between the space indentation of
 * consecutive lines.
 */
export type Indent = {
  /** What one level of indentation is: a tab, or a number of spaces. */
  unit: string
  /** How many columns a tab character takes. */
  tabSize: number
}

/** The indentation when a text does not tell, like `editor.insertSpaces` and `editor.tabSize: 4` in VS Code. */
export const DEFAULT_INDENT: Indent = { unit: "    ", tabSize: 4 }

/** Steps tried first when two are equally common. */
const PREFERRED = [4, 2, 8, 3, 6, 5, 7, 1]

/** Lines looked at: enough for a guess, and quick on a large file. */
const MAX_LINES = 10_000

export function detectIndent(text: string): Indent {
  let tabs = 0
  let spaces = 0
  const steps = new Map<number, number>()
  let previous = 0

  const lines = text.split("\n", MAX_LINES)
  for (const line of lines) {
    const width = /^[ \t]*/.exec(line)![0].length
    // Blank lines say nothing, nor do continuation lines of block comments (` * text`).
    if (width === line.length || line[width] === "*") continue

    if (line[0] === "\t") {
      tabs++
      previous = 0
      continue
    }

    const indent = /^ */.exec(line)![0].length
    if (indent > 0) spaces++
    // Only a step into a deeper level shows the unit; a mix of spaces and tabs shows nothing.
    if (indent > previous && line[indent] !== "\t") {
      const step = indent - previous
      if (step <= 8) steps.set(step, (steps.get(step) ?? 0) + 1)
    }
    previous = indent
  }

  if (tabs > spaces) return { unit: "\t", tabSize: DEFAULT_INDENT.tabSize }
  if (spaces === 0 || steps.size === 0) return DEFAULT_INDENT

  let best = 0
  let count = 0
  for (const step of PREFERRED) {
    const seen = steps.get(step) ?? 0
    if (seen > count) {
      best = step
      count = seen
    }
  }

  return { unit: " ".repeat(best), tabSize: best }
}
