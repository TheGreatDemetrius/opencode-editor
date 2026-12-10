import { describe, expect, test } from "bun:test"
import { highlightedFile, stepFile } from "./highlight"

const files = ["a.ts", "b.ts", "c.ts"]

describe("highlightedFile", () => {
  test("takes the explicit pick while it is listed, else the first result", () => {
    expect(highlightedFile(files, "b.ts")).toBe("b.ts")
    expect(highlightedFile(files, "gone.ts")).toBe("a.ts")
    expect(highlightedFile(files, undefined)).toBe("a.ts")
    expect(highlightedFile([], "a.ts")).toBeUndefined()
  })
})

describe("stepFile", () => {
  test("moves one row and stays within the list", () => {
    expect(stepFile(files, "b.ts", 1)).toBe("c.ts")
    expect(stepFile(files, "b.ts", -1)).toBe("a.ts")
    expect(stepFile(files, "c.ts", 1)).toBe("c.ts")
    expect(stepFile(files, "a.ts", -1)).toBe("a.ts")
  })

  test("starts at the near end without a current row", () => {
    expect(stepFile(files, undefined, 1)).toBe("a.ts")
    expect(stepFile(files, undefined, -1)).toBe("c.ts")
    expect(stepFile(files, "gone.ts", 1)).toBe("a.ts")
    expect(stepFile(files, "gone.ts", -1)).toBe("c.ts")
  })

  test("has nothing to highlight without results", () => {
    expect(stepFile([], undefined, 1)).toBeUndefined()
    expect(stepFile([], "a.ts", -1)).toBeUndefined()
  })
})
