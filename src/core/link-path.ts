/**
 * Parses the local links of an agent message: a path, a line and a column. The path is then confined to the
 * workspace by `resolveLinkPath`, so nothing outside the workspace is read or written.
 */

import { workspacePath } from "./paths"

export type LinkPath = {
  /** The path as written, with `/`; not yet checked against the workspace. */
  path: string
  /** 1-based. */
  line?: number
  /** 1-based. */
  column?: number
}

/** The longest link that is parsed; longer ones are left to other handlers. */
const MAX_LENGTH = 4096

/** The largest line or column of a link; larger numbers are plain path text. */
const MAX_POSITION = 1_000_000

/** Control characters, which a path never holds. */
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/

/** A URI scheme without a dot in its name; names with a dot are paths such as `foo.ts:42`. */
const SCHEME = /^([a-z][a-z0-9+-]*):/i

/** Extensions the editor leaves to the app's file plugin. */
const OTHER_FILES = new Set([
  // Images.
  "avif",
  "bmp",
  "gif",
  "heic",
  "heif",
  "ico",
  "jpeg",
  "jpg",
  "png",
  "psd",
  "svg",
  "tif",
  "tiff",
  "webp",
  // Video.
  "3gp",
  "avi",
  "flv",
  "m4v",
  "mkv",
  "mov",
  "mp4",
  "mpeg",
  "mpg",
  "ogv",
  "webm",
  "wmv",
  // Audio.
  "aac",
  "aif",
  "aiff",
  "flac",
  "m4a",
  "mid",
  "midi",
  "mp3",
  "oga",
  "ogg",
  "opus",
  "wav",
  "wma",
  // Fonts.
  "eot",
  "otf",
  "ttf",
  "woff",
  "woff2",
  // Archives and disk images.
  "7z",
  "bz2",
  "gz",
  "iso",
  "lz",
  "lzma",
  "rar",
  "tar",
  "tbz",
  "tgz",
  "txz",
  "xz",
  "zip",
  "zst",
  // Documents.
  "accdb",
  "doc",
  "docx",
  "mdb",
  "odp",
  "ods",
  "odt",
  "pdf",
  "ppt",
  "pptx",
  "xls",
  "xlsx",
  // Compiled and binary files.
  "a",
  "bin",
  "class",
  "dll",
  "dylib",
  "exe",
  "jar",
  "lib",
  "o",
  "obj",
  "pyc",
  "pyo",
  "so",
  "wasm",
  "war",
  // Databases.
  "db",
  "sqlite",
  "sqlite3",
  // The app's browser shows these better than the editor.
  "htm",
  "html",
])

/**
 * Parses an href or inline code as a workspace file link. Undefined when it is not a local path this plugin handles,
 * when it names a line range, or when it names another URI scheme.
 */
export function parseLink(href: string): LinkPath | undefined {
  const text = href.trim()
  if (!text || text.length > MAX_LENGTH || CONTROL.test(text)) return undefined
  // Anchors and queries without a path point inside the message, not at a file.
  if (text.startsWith("#") || text.startsWith("?")) return undefined

  if (/^file:/i.test(text)) return parseFileLink(text)

  // `C:/...` and `C:file` are paths, not schemes; every other scheme is another handler's.
  const scheme = SCHEME.exec(text)
  if (scheme && scheme[1]!.length > 1) return undefined

  const suffix = splitSuffix(text)
  if (!suffix) return undefined
  return linkPath(suffix.path, suffix)
}

/**
 * A path resolved against the folder the link was written in. Undefined when the base or the path is outside the
 * workspace, or when the path is home-relative or drive-relative.
 */
export function resolveLinkPath(root: string, base: string | undefined, path: string): string | undefined {
  if (path === "" || path === "~" || path.startsWith("~/") || path.startsWith("~\\")) return undefined

  const normalized = path.replace(/\\/g, "/")
  if (/^\//.test(normalized) || /^[a-z]:\//i.test(normalized)) return workspacePath(root, normalized)

  const directory = normalizeBase(base)
  if (directory === undefined) return undefined
  if (directory !== "" && workspacePath(root, directory) === undefined) return undefined

  return workspacePath(root, directory === "" ? normalized : `${directory}/${normalized}`)
}

/** Whether the editor opens a file with this path: text files, and anything the stop list does not name. */
export function isEditorFile(path: string): boolean {
  const name = path.slice(Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1)
  const dot = name.lastIndexOf(".")
  // `.env` and `Makefile` have no extension.
  if (dot <= 0) return true
  return !OTHER_FILES.has(name.slice(dot + 1).toLowerCase())
}

type Suffix = {
  /** The link without a line suffix. */
  path: string
  line?: number
  column?: number
}

/** A link's text with a line suffix separated from its path. Undefined for a line range. */
function splitSuffix(text: string): Suffix | undefined {
  // Ranges stay with the app's own file handler.
  if (/#L\d+(?:C\d+)?-L?\d+(?:C\d+)?$/i.test(text)) return undefined
  if (/:\d+-\d+$/.test(text)) return undefined

  const hash = /#L(\d+)(?:C(\d+))?$/i.exec(text)
  if (hash) {
    const line = position(hash[1])
    const column = hash[2] === undefined ? undefined : position(hash[2])
    if (line === undefined || (hash[2] !== undefined && column === undefined)) return { path: text }
    return { path: text.slice(0, hash.index), line, column }
  }

  const colon = /:(\d+)(?::(\d+))?$/.exec(text)
  if (colon) {
    // `C:42` is relative to the current folder of drive C, not a line.
    if (colon.index === 1 && /^[a-z]$/i.test(text[0]!)) return { path: text }
    const line = position(colon[1])
    const column = colon[2] === undefined ? undefined : position(colon[2])
    if (line === undefined || (colon[2] !== undefined && column === undefined)) return { path: text }
    return { path: text.slice(0, colon.index), line, column }
  }

  return { path: text }
}

/** A `file://` link: a local or UNC path, percent-decoded, with its line suffix taken before decoding. */
function parseFileLink(text: string): LinkPath | undefined {
  const suffix = splitSuffix(text)
  if (!suffix) return undefined

  let rest = suffix.path
  if (!/^file:/i.test(rest)) return undefined
  rest = rest.slice("file:".length)
  const hash = rest.indexOf("#")
  if (hash >= 0) rest = rest.slice(0, hash)
  const query = rest.indexOf("?")
  if (query >= 0) rest = rest.slice(0, query)

  let path: string
  if (rest.startsWith("//")) {
    let after = rest.slice(2)
    if (after === "localhost" || after.startsWith("localhost/") || after.startsWith("localhost\\")) {
      after = after.slice("localhost".length)
      path = after === "" ? "/" : after
    } else if (after.startsWith("/") || after.startsWith("\\")) {
      // `file:///home/me` and `file:///C:/work`, with one slash too many.
      path = after
    } else {
      // `file://server/share/...` is a UNC path.
      path = `//${after}`
    }
  } else {
    path = rest
  }

  // `/C:/work` is a drive path with a leading slash.
  if (/^\/[a-z]:([/\\]|$)/i.test(path)) path = path.slice(1)
  path = decode(path)
  if (path === "" || CONTROL.test(path)) return undefined
  return linkPath(path, suffix)
}

/** Percent-decodes a file link; a malformed escape stays as written. */
function decode(path: string): string {
  try {
    return decodeURIComponent(path)
  } catch {
    return path
  }
}

/** The parsed link with `/` separators, or undefined for an empty path. */
function linkPath(path: string, suffix: Suffix): LinkPath | undefined {
  const normalized = path.replace(/\\/g, "/")
  if (normalized === "") return undefined
  const link: LinkPath = { path: normalized }
  if (suffix.line !== undefined) {
    link.line = suffix.line
    if (suffix.column !== undefined) link.column = suffix.column
  }
  return link
}

/** A positive 1-based position; undefined when the number is zero, too large or not an integer. */
function position(value: string | undefined): number | undefined {
  if (!value || !/^\d+$/.test(value)) return undefined
  const number = Number(value)
  return Number.isSafeInteger(number) && number > 0 && number <= MAX_POSITION ? number : undefined
}

/** The base directory without a leading `./` or trailing `/`; undefined when it is not a plain path. */
function normalizeBase(base: string | undefined): string | undefined {
  if (base === undefined) return ""
  let directory = base.replace(/\\/g, "/")
  while (directory.startsWith("./")) directory = directory.slice(2)
  directory = directory.replace(/\/+$/, "")
  if (directory === ".") directory = ""
  if (CONTROL.test(directory)) return undefined
  return directory
}
