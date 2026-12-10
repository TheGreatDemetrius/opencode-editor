export type LineEnding = "\n" | "\r\n" | "\r"

export type ReadonlyReason = "utf-16" | "invalid-utf-8"

export type DecodedFile =
  | { kind: "text"; text: string; bom: boolean }
  /** Shown as text but never written back: UTF-16, or not valid UTF-8 (shown with replacement characters). */
  | { kind: "readonly"; text: string; reason: ReadonlyReason }
  | { kind: "binary" }

const BOM = "﻿"

export function decodeFile(bytes: Uint8Array): DecodedFile {
  const utf16 = decodeUtf16(bytes)
  if (utf16 !== undefined) return { kind: "readonly", text: utf16, reason: "utf-16" }

  if (bytes.includes(0)) return { kind: "binary" }

  const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf
  const body = bom ? bytes.subarray(3) : bytes

  try {
    // `ignoreBOM` keeps a second BOM as text, so it survives a round trip.
    return { kind: "text", text: new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(body), bom }
  } catch {
    return { kind: "readonly", text: new TextDecoder().decode(body), reason: "invalid-utf-8" }
  }
}

export function encodeFile(text: string, bom: boolean): Uint8Array {
  return new TextEncoder().encode(bom ? BOM + text : text)
}

/** The ending new lines get, as in Notepad++: that of the first line. */
export function lineEnding(text: string): LineEnding {
  const match = /\r\n|\r|\n/.exec(text)

  return (match?.[0] as LineEnding | undefined) ?? "\n"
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
