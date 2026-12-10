/**
 * Confines file paths to the workspace. The server's write endpoint accepts any path, so every path is checked
 * here before it is read or written. Symbolic links are not resolved: a link inside the workspace that points out
 * of it is not detected.
 */

/** Windows device names, which name a device rather than a file in any folder and with any extension. */
const DEVICE = /^(con|prn|aux|nul|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³])(\.|$)/i

/**
 * The path relative to the workspace, with `/` separators, or undefined when the path is outside the workspace or
 * is not a plain file path. Accepts an absolute path, which must lie under `root`, or a relative one.
 * Backslashes count as separators on every system.
 */
export function workspacePath(root: string, path: string): string | undefined {
  if (path.includes("\0") || root.includes("\0")) return undefined

  let relative = path
  if (isAbsolute(path)) {
    const base = absoluteSegments(root)
    const target = absoluteSegments(path)
    if (!base || !target || base.windows !== target.windows) return undefined

    const same = base.windows ? (x: string, y: string) => x.toLowerCase() === y.toLowerCase() : (x: string, y: string) => x === y
    const head = [base.prefix, ...base.segments]
    const full = [target.prefix, ...target.segments]
    if (full.length <= head.length || !head.every((segment, i) => same(segment, full[i]!))) return undefined
    relative = full.slice(head.length).join("/")
  } else if (/^[a-z]:/i.test(path)) {
    // Relative to the current folder of a drive: `C:file`.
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
  const base = absoluteSegments(root)
  if (relative === undefined || !base) return undefined

  // A POSIX root's prefix is the separator itself.
  const workspace = [base.prefix === "/" ? "" : base.prefix, ...base.segments].join("/") || "/"
  const fold = (text: string) => (base.windows ? text.toLowerCase() : text)

  return { workspace: fold(workspace), file: fold(relative) }
}

/** Whether a path is absolute on Windows or POSIX. */
function isAbsolute(path: string) {
  return /^[\\/]/.test(path) || /^[a-z]:[\\/]/i.test(path)
}

/**
 * Splits an absolute path into its root (drive, share or `/`) and normalized segments. Undefined for namespace
 * prefixes (`\\?\`, `\\.\`) and for paths that climb above their root.
 */
function absoluteSegments(path: string) {
  const drive = /^([a-z]:)[\\/]/i.exec(path)
  if (drive) {
    const segments = normalize(path.slice(3).split(/[\\/]/))
    return segments && { windows: true, prefix: drive[1]!.toUpperCase(), segments }
  }

  if (/^[\\/]{2}/.test(path)) {
    const parts = path.slice(2).split(/[\\/]/)
    const [server, share] = parts
    if (!server || !share || server === "?" || server === ".") return undefined
    const segments = normalize(parts.slice(2))
    return segments && { windows: true, prefix: `//${server}/${share}`, segments }
  }

  if (path.startsWith("/")) {
    const segments = normalize(path.slice(1).split("/"))
    return segments && { windows: false, prefix: "/", segments }
  }

  return undefined
}

/**
 * Resolves `.` and `..` and drops empty segments. Undefined when `..` climbs above the start or a name is not
 * plain: checked before resolving, so `a/.. /..` cannot climb out.
 */
function normalize(parts: string[]) {
  const segments: string[] = []
  for (const part of parts) {
    if (part === "" || part === ".") continue
    if (part === "..") {
      if (segments.length === 0) return undefined
      segments.pop()
      continue
    }
    if (!isPlainName(part)) return undefined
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
