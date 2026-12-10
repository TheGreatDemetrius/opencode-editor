import { describe, expect, test } from "bun:test"
import { DEFAULT_INDENT, detectIndent } from "./indent"

describe("detectIndent", () => {
  test("four spaces when the text does not tell", () => {
    expect(detectIndent("")).toEqual(DEFAULT_INDENT)
    expect(detectIndent("a\nb\n\nc")).toEqual(DEFAULT_INDENT)
    expect(DEFAULT_INDENT).toEqual({ unit: "    ", tabSize: 4 })
  })

  test("tabs", () => {
    expect(detectIndent("a {\n\tb\n\t\tc\n}")).toEqual({ unit: "\t", tabSize: 4 })
  })

  test("two spaces", () => {
    expect(detectIndent("a {\n  b {\n    c\n  }\n}\nd {\n  e\n}")).toEqual({ unit: "  ", tabSize: 2 })
  })

  test("four spaces", () => {
    expect(detectIndent("def a():\n    if b:\n        c\n    d\n")).toEqual({ unit: "    ", tabSize: 4 })
  })

  test("more space-indented lines than tab-indented ones win", () => {
    expect(detectIndent("a\n  b\n  c\n\td")).toEqual({ unit: "  ", tabSize: 2 })
  })

  test("block comment continuations and blank lines are ignored", () => {
    expect(detectIndent("/**\n * a\n * b\n */\nf {\n    g\n\n    h\n}")).toEqual({ unit: "    ", tabSize: 4 })
  })

  test("an equal count prefers the more usual step", () => {
    expect(detectIndent("a\n  b\nc\n    d")).toEqual({ unit: "    ", tabSize: 4 })
  })
})
