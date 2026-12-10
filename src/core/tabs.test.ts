import { describe, expect, test } from "bun:test"
import { fileName, fileTabId, START_TAB, tabPath } from "./tabs"

describe("tab ids", () => {
  test("a file tab holds its path", () => {
    expect(tabPath(fileTabId("src/a b.ts"))).toBe("src/a b.ts")
    expect(tabPath(fileTabId("file:x"))).toBe("file:x")
  })

  test("other tabs have no path", () => {
    expect(tabPath(START_TAB)).toBeUndefined()
    expect(tabPath("file:")).toBeUndefined()
    expect(tabPath("other")).toBeUndefined()
  })
})

describe("fileName", () => {
  test("is the last name of the path", () => {
    expect(fileName("src/core/a.ts")).toBe("a.ts")
    expect(fileName("a.ts")).toBe("a.ts")
  })
})
