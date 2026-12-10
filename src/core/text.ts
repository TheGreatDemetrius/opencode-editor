export type LineEnding = "\n" | "\r\n" | "\r"

export type DecodedFile =
  | { kind: "text"; text: string; bom: boolean }
  /** Not valid UTF-8: shown with replacement characters and never written back. */
  | { kind: "readonly"; text: string }
  | { kind: "binary" }

const BOM = "﻿"

export function decodeFile(bytes: Uint8Array): DecodedFile {
  if (bytes.includes(0)) return { kind: "binary" }

  const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf
  const body = bom ? bytes.subarray(3) : bytes

  try {
    // `ignoreBOM` keeps a second BOM as text, so it survives a round trip.
    return { kind: "text", text: new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(body), bom }
  } catch {
    return { kind: "readonly", text: new TextDecoder().decode(body) }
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
