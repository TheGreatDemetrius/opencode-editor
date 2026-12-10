/**
 * Confines file paths to the workspace. The server's write endpoint accepts any path, so every path is checked
 * here before it is read or written. Symbolic links are not resolved: a link inside the workspace that points out
 * of it is not detected.
 */

/** Windows device names, which name a device rather than a file in any folder and with any extension. */
const DEVICE = /^(con|prn|aux|nul|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³])(\.|$)/i

/**
 * The path relative to the workspace, with `/` separators, or undefined when the path is outside the workspace or
 * is not a plain file path, or when `root` is not absolute. Accepts an absolute path, which must lie under `root`,
 * or a relative one.
 * Backslashes count as separators on every system.
 */
export function workspacePath(root: string, path: string): string | undefined {
  if (path.includes("\0") || root.includes("\0")) return undefined

  // Without an absolute root there is no workspace to confine to, nor a key for the file (`fileKey`).
  const base = absoluteSegments(root, anyName)
  if (!base) return undefined

  let relative = path
  if (isAbsolute(path)) {
    const same = base.windows ? (x: string, y: string) => x.toLowerCase() === y.toLowerCase() : (x: string, y: string) => x === y
    // The root's own folders may have any name; names below it must be plain, checked before `..` is resolved.
    const plainBelowRoot: NameCheck = (segment, depth) =>
      (depth < base.segments.length && same(segment, base.segments[depth]!)) || isPlainName(segment)
    const target = absoluteSegments(path, plainBelowRoot)
    if (!target || base.windows !== target.windows) return undefined

    const head = [base.prefix, ...base.segments]
    const full = [target.prefix, ...target.segments]
    if (full.length <= head.length || !head.every((segment, i) => same(segment, full[i]!))) return undefined
    relative = full.slice(head.length).join("/")
  } else if (base.windows && /^[a-z]:/i.test(path)) {
    // Relative to the current folder of a drive: `C:file`. Under a POSIX root it is an ordinary name.
    return undefined
  }

  const segments = normalize(relative.split(/[\\/]/))
  if (!segments || segments.length === 0) return undefined

  return segments.join("/")
}

/**
 * A comparison key for a file of the workspace, the same for every spelling of its path: `src\a.ts`, `./src/a.ts`
 * and an absolute path under `root`. Case is ignored under a Windows root, as on its file systems; the server does
 * not say whether a file system is case-sensitive. The workspace and the file stay separate parts, so a file seen
 * from two nested workspaces has two keys. Undefined when the path is outside the workspace.
 */
export function fileKey(root: string, path: string): { workspace: string; file: string } | undefined {
  const relative = workspacePath(root, path)
  const base = absoluteSegments(root, anyName)
  if (relative === undefined || !base) return undefined

  // A POSIX root's prefix is the separator itself.
  const workspace = [base.prefix === "/" ? "" : base.prefix, ...base.segments].join("/") || "/"
  const fold = (text: string) => (base.windows ? text.toLowerCase() : text)

  return { workspace: fold(workspace), file: fold(relative) }
}

/**
 * The line ending of a file without line breaks, like `files.eol: auto` in VS Code: that of the server's system,
 * told by the workspace path, since the server does not report it.
 */
export function defaultLineEnding(root: string): "\n" | "\r\n" {
  return absoluteSegments(root, anyName)?.windows ? "\r\n" : "\n"
}

/** Whether a name may stand at a depth of a path (0 for the first name after the drive, share or `/`). */
type NameCheck = (segment: string, depth: number) => boolean

/** Accepts every name: for a workspace root, whose folders are not chosen through the plugin. */
const anyName: NameCheck = () => true

/** Whether a path is absolute on Windows or POSIX. */
function isAbsolute(path: string) {
  return /^[\\/]/.test(path) || /^[a-z]:[\\/]/i.test(path)
}

/**
 * Splits an absolute path into its root (drive, share or `/`) and normalized segments. Undefined for namespace
 * prefixes (`\\?\`, `\\.\`), for paths that climb above their root, and for names `check` refuses.
 */
function absoluteSegments(path: string, check: NameCheck) {
  const drive = /^([a-z]:)[\\/]/i.exec(path)
  if (drive) {
    const segments = normalize(path.slice(3).split(/[\\/]/), check)
    return segments && { windows: true, prefix: drive[1]!.toUpperCase(), segments }
  }

  if (/^[\\/]{2}/.test(path)) {
    const parts = path.slice(2).split(/[\\/]/)
    const [server, share] = parts
    if (!server || !share || server === "?" || server === ".") return undefined
    const segments = normalize(parts.slice(2), check)
    return segments && { windows: true, prefix: `//${server}/${share}`, segments }
  }

  if (path.startsWith("/")) {
    const segments = normalize(path.slice(1).split("/"), check)
    return segments && { windows: false, prefix: "/", segments }
  }

  return undefined
}

/**
 * Resolves `.` and `..` and drops empty segments. Undefined when `..` climbs above the start or a name is not
 * plain: checked before resolving, so `a/.. /..` cannot climb out.
 */
function normalize(parts: string[], check: NameCheck = isPlainName) {
  const segments: string[] = []
  for (const part of parts) {
    if (part === "" || part === ".") continue
    if (part === "..") {
      if (segments.length === 0) return undefined
      segments.pop()
      continue
    }
    if (!check(part, segments.length)) return undefined
    segments.push(part)
  }

  return segments
}

/**
 * A name Windows will not reinterpret: no device name, and no trailing dot or space, which Windows strips
 * (`.. ` would mean `..`).
 */
function isPlainName(segment: string) {
  return !DEVICE.test(segment) && !/[. ]$/.test(segment)
}
