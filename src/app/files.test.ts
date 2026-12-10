import { describe, expect, test } from "bun:test"
import { LARGE_FILE_SIZE } from "../core/size"
import { probeSize } from "./files"

/** The error the API client throws for an answer whose status it did not expect. */
function unexpected(status: number) {
  return Object.assign(new Error(`UnexpectedStatus: ${status}`, { cause: { status } }), {
    name: "ClientError",
    reason: "UnexpectedStatus",
  })
}

describe("probeSize", () => {
  test("a partial answer means the file has a byte past the limit", async () => {
    expect(await probeSize(() => Promise.reject(unexpected(206)))).toBe("over")
  })

  test("an unsatisfiable range means the file is within the limit", async () => {
    expect(await probeSize(() => Promise.reject(unexpected(416)))).toBe("within")
  })

  test("a server that ignores the range sends the whole file", async () => {
    const small = new Uint8Array([1, 2, 3])
    expect(await probeSize(() => Promise.resolve(small))).toBe(small)
    expect(await probeSize(() => Promise.resolve(new Uint8Array(LARGE_FILE_SIZE + 1)))).toBe("over")
  })

  test("any other failure is thrown", async () => {
    const missing = { _tag: "FileNotFoundError" }
    await expect(probeSize(() => Promise.reject(missing))).rejects.toBe(missing)
    await expect(probeSize(() => Promise.reject(unexpected(500)))).rejects.toThrow("UnexpectedStatus: 500")
  })
})
