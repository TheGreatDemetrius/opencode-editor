/** The line endings a document can be saved with. A lone CR is read as a line break and saved as CRLF. */
export type LineEnding = "\n" | "\r\n"

export type ReadonlyReason = "utf-16" | "invalid-utf-8"

/** A file as the editor shows it: line breaks are always LF in `text`. */
export type DecodedFile =
  /**
   * UTF-8: saved with `eol`, and with a BOM if it had one. `hash` is a fingerprint of the file as on disk, so that
   * a change of line endings alone, which `text` does not show, still counts as a change.
   */
  | { kind: "text"; text: string; bom: boolean; eol: LineEnding; hash: string }
  /** Shown as text but never written back: UTF-16, or not valid UTF-8 (shown with replacement characters). */
  | { kind: "readonly"; text: string; reason: ReadonlyReason }
  | { kind: "binary" }

const BOM = "﻿"

/**
 * Decodes a file read from disk. `fallback` is the line ending of a file without line breaks: CRLF under a Windows
 * workspace, LF elsewhere (see `defaultLineEnding`).
 */
export function decodeFile(bytes: Uint8Array, fallback: LineEnding): DecodedFile {
  const utf16 = decodeUtf16(bytes)
  if (utf16 !== undefined) return { kind: "readonly", text: toLF(utf16), reason: "utf-16" }

  if (bytes.includes(0)) return { kind: "binary" }

  const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf
  const body = bom ? bytes.subarray(3) : bytes

  let text: string
  try {
    // `ignoreBOM` keeps a second BOM as text, so it survives a round trip.
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(body)
  } catch {
    return { kind: "readonly", text: toLF(new TextDecoder().decode(body)), reason: "invalid-utf-8" }
  }

  return { kind: "text", text: toLF(text), bom, eol: lineEnding(text, fallback), hash: fingerprint(bytes) }
}

/**
 * A fingerprint of a file's bytes (cyrb53, 53 bits), for noticing that a file changed. Not cryptographic: equal
 * fingerprints mean equal files only by a wide margin of probability.
 */
export function fingerprint(bytes: Uint8Array): string {
  let h1 = 0xdeadbeef ^ bytes.length
  let h2 = 0x41c6ce57 ^ bytes.length
  for (const byte of bytes) {
    h1 = Math.imul(h1 ^ byte, 2654435761)
    h2 = Math.imul(h2 ^ byte, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)

  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)
}

/** The bytes to write: every line break as `eol`, and a BOM if asked. */
export function encodeFile(text: string, bom: boolean, eol: LineEnding): Uint8Array {
  const lines = toLF(text)
  return new TextEncoder().encode((bom ? BOM : "") + (eol === "\n" ? lines : lines.replaceAll("\n", eol)))
}

/**
 * The line ending of a document, as in VS Code: CRLF when more than half of the line breaks are CRLF or CR, LF
 * otherwise, and `fallback` for a text without line breaks.
 */
export function lineEnding(text: string, fallback: LineEnding): LineEnding {
  let total = 0
  let cr = 0
  for (const match of text.matchAll(/\r\n?|\n/g)) {
    total++
    if (match[0] !== "\n") cr++
  }

  if (total === 0) return fallback
  return cr > total / 2 ? "\r\n" : "\n"
}

/** Turns every line break into LF, as the editor holds text. */
export function toLF(text: string): string {
  return text.replace(/\r\n?/g, "\n")
}

/**
 * Decodes UTF-16 marked by a BOM, or without one when it looks like text: every NUL byte at the same parity, and
 * no control characters but whitespace. UTF-32 is left to the binary check.
 */
function decodeUtf16(bytes: Uint8Array): string | undefined {
  if (bytes[0] === 0xff && bytes[1] === 0xfe && !(bytes[2] === 0 && bytes[3] === 0)) return decode(bytes, "utf-16le")
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return decode(bytes, "utf-16be")
  if (bytes.length < 2 || bytes.length % 2 !== 0) return undefined

  let even = 0
  let odd = 0
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] !== 0) continue
    if (i % 2 === 0) even++
    else odd++
  }

  // Mostly ASCII text: a NUL in every other byte, and never in the other half.
  const half = bytes.length / 2
  const encoding = odd >= half / 2 && even === 0 ? "utf-16le" : even >= half / 2 && odd === 0 ? "utf-16be" : undefined
  if (!encoding) return undefined

  const text = decode(bytes, encoding)

  return text !== undefined && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text) ? text : undefined
}

function decode(bytes: Uint8Array, encoding: "utf-16le" | "utf-16be") {
  try {
    // The decoder drops a leading BOM by default.
    return new TextDecoder(encoding, { fatal: true }).decode(bytes)
  } catch {
    return undefined
  }
}
