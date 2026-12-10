import { describe, expect, test } from "bun:test"
import { diffLines, restoreLineEndings, splitLines } from "./lines"
import { decodeFile, encodeFile } from "./text"

/** The text as the editor holds it: every ending turned into LF. */
const normalized = (text: string) => text.replace(/\r\n?/g, "\n")

describe("restoreLineEndings", () => {
  test("leaves untouched lines of a mixed file byte for byte", async () => {
    const bytes = await Bun.file(new URL("../../test/fixtures/mixed.txt", import.meta.url)).bytes()
    const file = decodeFile(bytes)
    if (file.kind !== "text") throw new Error(`expected text, got ${file.kind}`)

    const edited = normalized(file.text).replace("three", "THREE")
    const saved = encodeFile(restoreLineEndings(file.text, edited), file.bom)

    expect(new TextDecoder().decode(saved)).toBe("one\r\ntwo\nTHREE\rfour")
  })

  test("returns the text unchanged when nothing was edited", () => {
    const text = "a\r\nb\nc\rd\r\n"
    expect(restoreLineEndings(text, normalized(text))).toBe(text)
  })

  test("gives new lines the ending of the first line", () => {
    expect(restoreLineEndings("a\r\nb\nc", "a\nnew\nb\nc")).toBe("a\r\nnew\r\nb\nc")
    expect(restoreLineEndings("a\nb\r\nc", "a\nb\nc\nd")).toBe("a\nb\r\nc\nd")
  })

  test("splitting a line keeps its ending on the second half", () => {
    expect(restoreLineEndings("ab\r\ncd\nef", "ab\nc\nd\nef")).toBe("ab\r\nc\r\nd\nef")
  })

  test("joining lines keeps the ending of the second one", () => {
    expect(restoreLineEndings("ab\r\ncd\nef", "abcd\nef")).toBe("abcd\nef")
  })

  test("deleting lines keeps the endings of the rest", () => {
    expect(restoreLineEndings("a\r\nb\nc\rd", "a\nd")).toBe("a\r\nd")
    expect(restoreLineEndings("a\r\nb\nc\rd", "a\nc\nd")).toBe("a\r\nc\rd")
  })

  test("keeps endings around separate edits", () => {
    const original = "1\r\n2\n3\r4\r\n5\n6\r7"
    expect(restoreLineEndings(original, "1\nX\n3\n4\n5\nY\n7")).toBe("1\r\nX\n3\r4\r\n5\nY\r7")
  })

  test("adds an ending to the old last line when text is appended", () => {
    expect(restoreLineEndings("a\rb", "a\nb\nc")).toBe("a\rb\rc")
  })

  test("handles empty texts", () => {
    expect(restoreLineEndings("", "a\nb")).toBe("a\nb")
    expect(restoreLineEndings("a\r\nb", "")).toBe("")
  })

  test("keeps untouched lines after a change too large to diff", () => {
    const lines = Array.from({ length: 3000 }, (_, i) => `line ${i}`)
    const original = lines.map((line, i) => line + (i % 2 ? "\r\n" : "\n")).join("")
    const edited = [...lines.map((line) => `${line}!`), ""].join("\n")
    const restored = restoreLineEndings(original, edited)

    expect(restored.split(/\r\n|\n/)).toEqual(edited.split("\n"))
    // Paired from the end of the block, so every line keeps the ending of the line it replaced.
    expect(restored).toBe(lines.map((line, i) => `${line}!` + (i % 2 ? "\r\n" : "\n")).join(""))
  })
})

describe("splitLines", () => {
  test("splits on every kind of ending", () => {
    expect(splitLines("a\r\nb\nc\rd")).toEqual({ lines: ["a", "b", "c", "d"], endings: ["\r\n", "\n", "\r"] })
    expect(splitLines("a\n")).toEqual({ lines: ["a", ""], endings: ["\n"] })
    expect(splitLines("")).toEqual({ lines: [""], endings: [] })
  })
})

describe("diffLines", () => {
  test("finds a minimal edit script", () => {
    expect(diffLines(["a", "b", "c", "d"], ["a", "x", "c", "d", "e"])).toEqual([
      { equal: true, before: 0, after: 0, length: 1 },
      { equal: false, before: 1, beforeLength: 1, after: 1, afterLength: 1 },
      { equal: true, before: 2, after: 2, length: 2 },
      { equal: false, before: 4, beforeLength: 0, after: 4, afterLength: 1 },
    ])
  })

  test("covers both lists for random edits", () => {
    let seed = 1
    const random = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31
      return seed % n
    }

    for (let round = 0; round < 200; round++) {
      const a = Array.from({ length: random(30) }, () => String(random(5)))
      const b = Array.from({ length: random(30) }, () => String(random(5)))
      let before = 0
      let after = 0
      for (const hunk of diffLines(a, b)) {
        expect(hunk.before).toBe(before)
        expect(hunk.after).toBe(after)
        if (hunk.equal) {
          expect(b.slice(after, after + hunk.length)).toEqual(a.slice(before, before + hunk.length))
          before += hunk.length
          after += hunk.length
        } else {
          before += hunk.beforeLength
          after += hunk.afterLength
        }
      }
      expect([before, after]).toEqual([a.length, b.length])
    }
  })
})
