import { describe, expect, test } from "bun:test"
import { decodeFile, encodeFile, fingerprint, lineEnding, toLF } from "./text"

const fixture = (name: string) => Bun.file(new URL(`../../test/fixtures/${name}`, import.meta.url)).bytes()

/** Decodes a fixture that must be editable text. */
const text = async (name: string) => {
  const file = decodeFile(await fixture(name), "\n")
  if (file.kind !== "text") throw new Error(`expected text, got ${file.kind}`)
  return file
}

const decoded = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

describe("decodeFile", () => {
  for (const name of ["lf.txt", "crlf.txt", "bom.txt"]) {
    test(`round-trips ${name} byte for byte`, async () => {
      const file = await text(name)
      const bytes = encodeFile(file.text, file.bom, file.eol)
      expect(bytes).toEqual(new Uint8Array(await fixture(name)))
      expect(fingerprint(bytes)).toBe(file.hash)
    })
  }

  test("gives the editor LF line breaks", async () => {
    expect(await text("crlf.txt")).toMatchObject({ kind: "text", text: "one\ntwo\n", bom: false, eol: "\r\n" })
  })

  test("keeps the BOM out of the text", async () => {
    expect(await text("bom.txt")).toMatchObject({ kind: "text", text: "one\ntwo\n", bom: true, eol: "\r\n" })
  })

  test("saves a mixed file with its prevailing line ending", async () => {
    const file = await text("mixed.txt")
    expect(file).toMatchObject({ kind: "text", text: "one\ntwo\nthree\nfour", bom: false, eol: "\r\n" })
    expect(decoded(encodeFile(file.text, file.bom, file.eol))).toBe("one\r\ntwo\r\nthree\r\nfour")
  })

  test("saves CR line breaks as CRLF, as VS Code does", async () => {
    const file = await text("cr.txt")
    expect(file.eol).toBe("\r\n")
    expect(decoded(encodeFile(file.text, file.bom, file.eol))).toBe("one\r\ntwo\r\n")
  })

  test("gives a file without line breaks the fallback ending", () => {
    const bytes = new TextEncoder().encode("one line")
    expect(decodeFile(bytes, "\n")).toMatchObject({ eol: "\n" })
    expect(decodeFile(bytes, "\r\n")).toMatchObject({ eol: "\r\n" })
  })

  test("tells files apart by their line endings", () => {
    const crlf = decodeFile(new TextEncoder().encode("a\r\nb\r\nc\r\n"), "\n")
    const mixed = decodeFile(new TextEncoder().encode("a\r\nb\nc\r\n"), "\n")
    expect(crlf).toMatchObject({ text: "a\nb\nc\n", eol: "\r\n" })
    expect(mixed).toMatchObject({ text: "a\nb\nc\n", eol: "\r\n" })
    if (crlf.kind !== "text" || mixed.kind !== "text") throw new Error("expected text")
    expect(crlf.hash).not.toBe(mixed.hash)
  })

  test("opens invalid UTF-8 read-only", async () => {
    expect(decodeFile(await fixture("latin1.txt"), "\n")).toEqual({
      kind: "readonly",
      text: "caf�\n",
      reason: "invalid-utf-8",
    })
  })

  test("rejects binary files", async () => {
    expect(decodeFile(await fixture("binary.bin"), "\n")).toEqual({ kind: "binary" })
  })

  for (const name of ["utf16le.txt", "utf16be.txt", "utf16le-nobom.txt"]) {
    test(`opens ${name} read-only rather than as binary`, async () => {
      expect(decodeFile(await fixture(name), "\n")).toEqual({ kind: "readonly", text: "one\ntwo\n", reason: "utf-16" })
    })
  }

  test("keeps binary data with alternating NULs binary", () => {
    expect(decodeFile(new Uint8Array([0x01, 0, 0x02, 0, 0x03, 0]), "\n")).toEqual({ kind: "binary" })
  })

  test("leaves UTF-32 to the binary check", () => {
    expect(decodeFile(new Uint8Array([0xff, 0xfe, 0, 0, 0x61, 0, 0, 0]), "\n")).toEqual({ kind: "binary" })
  })
})

describe("encodeFile", () => {
  test("writes every line break with the document's ending", () => {
    expect(decoded(encodeFile("a\nb\r\nc\rd", false, "\r\n"))).toBe("a\r\nb\r\nc\r\nd")
    expect(decoded(encodeFile("a\r\nb", false, "\n"))).toBe("a\nb")
  })
})

describe("lineEnding", () => {
  test("follows the majority, CRLF only above half", () => {
    expect(lineEnding("a\r\nb\r\nc\n", "\n")).toBe("\r\n")
    expect(lineEnding("a\r\nb\nc\n", "\n")).toBe("\n")
    expect(lineEnding("a\r\nb\n", "\r\n")).toBe("\n")
    expect(lineEnding("a\rb\r\nc\n", "\n")).toBe("\r\n")
  })

  test("uses the fallback without line breaks", () => {
    expect(lineEnding("a", "\n")).toBe("\n")
    expect(lineEnding("a", "\r\n")).toBe("\r\n")
  })
})

describe("toLF", () => {
  test("turns CRLF and CR into LF", () => {
    expect(toLF("a\r\nb\rc\nd")).toBe("a\nb\nc\nd")
  })
})

describe("fingerprint", () => {
  test("is stable and tells close inputs apart", () => {
    const a = new TextEncoder().encode("hello\n")
    expect(fingerprint(a)).toBe(fingerprint(new Uint8Array(a)))
    expect(fingerprint(a)).not.toBe(fingerprint(new TextEncoder().encode("hello\r\n")))
    expect(fingerprint(new Uint8Array())).not.toBe(fingerprint(new Uint8Array([0])))
  })
})
