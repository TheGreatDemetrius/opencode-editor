import { describe, expect, test } from "bun:test"
import { decodeFile, encodeFile, lineEnding } from "./text"

const fixture = (name: string) => Bun.file(new URL(`../../test/fixtures/${name}`, import.meta.url)).bytes()

describe("decodeFile", () => {
  for (const name of ["lf.txt", "crlf.txt", "cr.txt", "mixed.txt", "bom.txt"]) {
    test(`round-trips ${name} byte for byte`, async () => {
      const bytes = await fixture(name)
      const file = decodeFile(bytes)

      if (file.kind !== "text") throw new Error(`expected text, got ${file.kind}`)

      expect(encodeFile(file.text, file.bom)).toEqual(new Uint8Array(bytes))
    })
  }

  test("keeps the BOM out of the text", async () => {
    expect(decodeFile(await fixture("bom.txt"))).toEqual({ kind: "text", text: "one\r\ntwo\r\n", bom: true })
  })

  test("opens invalid UTF-8 read-only", async () => {
    expect(decodeFile(await fixture("latin1.txt")).kind).toBe("readonly")
  })

  test("rejects binary files", async () => {
    expect(decodeFile(await fixture("binary.bin"))).toEqual({ kind: "binary" })
  })

  for (const name of ["utf16le.txt", "utf16be.txt", "utf16le-nobom.txt"]) {
    test(`opens ${name} read-only rather than as binary`, async () => {
      expect(decodeFile(await fixture(name))).toEqual({ kind: "readonly", text: "one\r\ntwo\r\n", reason: "utf-16" })
    })
  }

  test("keeps binary data with alternating NULs binary", () => {
    expect(decodeFile(new Uint8Array([0x01, 0, 0x02, 0, 0x03, 0]))).toEqual({ kind: "binary" })
  })

  test("leaves UTF-32 to the binary check", () => {
    expect(decodeFile(new Uint8Array([0xff, 0xfe, 0, 0, 0x61, 0, 0, 0]))).toEqual({ kind: "binary" })
  })
})

describe("lineEnding", () => {
  test("follows the first line", () => {
    expect(lineEnding("a\r\nb\n")).toBe("\r\n")
    expect(lineEnding("a\rb\n")).toBe("\r")
    expect(lineEnding("a\nb\r\n")).toBe("\n")
  })

  test("defaults to LF", () => {
    expect(lineEnding("a")).toBe("\n")
  })
})
