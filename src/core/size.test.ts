import { expect, test } from "bun:test"
import { formatSize, LARGE_FILE_SIZE } from "./size"

test("formatSize", () => {
  expect(formatSize(0)).toBe("0 B")
  expect(formatSize(1023)).toBe("1023 B")
  expect(formatSize(1536)).toBe("1.5 KB")
  expect(formatSize(LARGE_FILE_SIZE)).toBe("2.0 MB")
})
