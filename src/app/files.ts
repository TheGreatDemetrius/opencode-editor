import type { Context } from "@opencode/plugin/gui"
import { defaultLineEnding, workspacePath } from "../core/paths"
import { LARGE_FILE_SIZE } from "../core/size"
import type { ReadEvent } from "../core/store"
import { decodeFile, type LineEnding } from "../core/text"

/** A file of a workspace on a server, as one document holds it. */
export type FileTarget = {
  /** The document's key, the same for every spelling of the path. */
  key: string
  /** The server's id. */
  server: string
  /** The workspace folder: an absolute path on the server. */
  root: string
  /** The path relative to the workspace, with `/`. */
  path: string
}

/**
 * Reads and writes workspace files through the server of the workspace. The server's write endpoint accepts any
 * path, so a path that is not plainly inside the workspace is refused here, before any request.
 */
export class FileAccess {
  readonly #ctx: Context

  constructor(ctx: Context) {
    this.#ctx = ctx
  }

  /** Reads a file as a read result for the document store. A file over the size limit is read only when `large`. */
  async read(target: FileTarget, large: boolean): Promise<ReadEvent> {
    if (!inside(target)) return { type: "failed", message: this.#ctx.t("error.outside") }
    const server = this.#ctx.servers.get(target.server)
    if (!server) return { type: "failed", message: this.#ctx.t("error.server") }

    const input = { location: { directory: target.root }, path: target.path }
    try {
      const probe = large
        ? undefined
        : await probeSize(() => server.client.file.read(input, { headers: { range: LIMIT_RANGE } }))
      if (probe === "over") return { type: "tooLarge" }
      // Raw bytes, not the app's decoded text: only they show a BOM, line endings and invalid UTF-8.
      const bytes = probe instanceof Uint8Array ? probe : await server.client.file.read(input)
      // The file may have grown since the size was checked.
      if (!large && bytes.length > LARGE_FILE_SIZE) return { type: "tooLarge" }
      return { type: "loaded", file: decodeFile(bytes, this.lineEnding(target)) }
    } catch (error) {
      if (isTagged(error, "FileNotFoundError")) return { type: "loaded", file: null }
      return { type: "failed", message: this.message(error) }
    }
  }

  /** Writes a file, creating it if needed. Throws when the write fails. */
  async write(target: FileTarget, bytes: Uint8Array): Promise<void> {
    if (!inside(target)) throw new Error(this.#ctx.t("error.outside"))
    const server = this.#ctx.servers.get(target.server)
    if (!server) throw new Error(this.#ctx.t("error.server"))

    await server.client.experimental.file.write({
      location: { directory: target.root },
      path: target.path,
      payload: bytes,
    })
  }

  /** The line ending of a new line in a file without any: that of the server's system. */
  lineEnding(target: FileTarget): LineEnding {
    return defaultLineEnding(target.root)
  }

  /** A failure as people read it. */
  message(error: unknown): string {
    if (error instanceof Error && error.message) return error.message
    if (typeof error === "object" && error !== null && "message" in error && typeof error.message === "string") {
      return error.message
    }
    return this.#ctx.t("error.unknown")
  }
}

/** The first byte past the size limit: a file has it only when it is over the limit. */
const LIMIT_RANGE = `bytes=${LARGE_FILE_SIZE}-${LARGE_FILE_SIZE}`

/**
 * Whether a file is over the size limit, learned without reading it: `probe` asks for the first byte past the limit.
 * The server answers 206 when the file has that byte and 416 when it does not. The client takes only a 200 and drops
 * the body of any other answer, so the status comes back in its error. A server that ignores the range sends the
 * whole file with a 200: then the bytes come back, unless there are too many. Any other failure is thrown, as a full
 * read would throw it.
 */
export async function probeSize(probe: () => Promise<Uint8Array>): Promise<"over" | "within" | Uint8Array> {
  try {
    const bytes = await probe()
    return bytes.length > LARGE_FILE_SIZE ? "over" : bytes
  } catch (error) {
    const status = unexpectedStatus(error)
    if (status === 206) return "over"
    if (status === 416) return "within"
    throw error
  }
}

/** The status of an answer the client did not expect, as its error carries it. */
function unexpectedStatus(error: unknown): number | undefined {
  if (!(error instanceof Error) || !("reason" in error) || error.reason !== "UnexpectedStatus") return undefined
  const cause = error.cause
  if (typeof cause !== "object" || cause === null || !("status" in cause)) return undefined
  return typeof cause.status === "number" ? cause.status : undefined
}

/** Whether a target's path is a plain path inside its workspace, as `workspacePath` spells it. */
function inside(target: FileTarget) {
  return workspacePath(target.root, target.path) === target.path
}

function isTagged(error: unknown, tag: string) {
  return typeof error === "object" && error !== null && "_tag" in error && error._tag === tag
}
