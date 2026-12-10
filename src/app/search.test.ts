import { describe, expect, test } from "bun:test"
import type { Context, MountedSession } from "@opencode/plugin/gui"
import { FileSearch } from "./search"

type SearchInput = { location: { directory: string }; query: string; type: "file"; limit: number }

/** A session whose server answers file searches from `answer`. */
function setup(answer: (input: SearchInput) => Promise<{ data: Array<{ path: string; type: "file" }> }>) {
  const inputs: SearchInput[] = []
  const server = {
    client: {
      file: {
        find(input: SearchInput) {
          inputs.push(input)
          return answer(input)
        },
      },
    },
  }
  const owner = new AbortController()
  const ctx = {
    signal: owner.signal,
    servers: { get: () => server },
    t: (key: string) => key,
  } as unknown as Context
  const session = {
    key: "local\nses",
    directory: "C:\\work",
    server: { id: "local", connected: true },
  } as unknown as MountedSession
  return { search: new FileSearch(ctx), session, inputs, disconnect: () => owner.abort() }
}

const found = (...paths: string[]) => Promise.resolve({ data: paths.map((path) => ({ path, type: "file" as const })) })

describe("FileSearch", () => {
  test("searches the session's workspace and lists only paths inside it", async () => {
    const { search, session, inputs } = setup(() => found("src\\a.ts", "../secret"))

    search.setQuery(session, " a ")
    expect(search.view(session)).toEqual({ status: "loading" })

    await Bun.sleep(1)
    expect(inputs).toEqual([{ location: { directory: "C:\\work" }, query: "a", type: "file", limit: 200 }])
    expect(search.view(session)).toEqual({ status: "results", files: ["src/a.ts"], stale: false })
  })

  test("a newer query drops the answer of the search it replaced", async () => {
    const answers: Array<(value: { data: Array<{ path: string; type: "file" }> }) => void> = []
    const { search, session } = setup(() => new Promise((resolve) => answers.push(resolve)))

    search.setQuery(session, "a")
    search.setQuery(session, "ab")
    answers[0]!({ data: [{ path: "a.ts", type: "file" }] })
    answers[1]!({ data: [{ path: "ab.ts", type: "file" }] })
    await Bun.sleep(1)

    expect(search.view(session)).toEqual({ status: "results", files: ["ab.ts"], stale: false })
  })

  test("clearing the filter shows the tree again", async () => {
    const { search, session } = setup(() => found("src/a.ts"))
    search.setQuery(session, "a")
    await Bun.sleep(1)
    search.setQuery(session, "")

    expect(search.view(session)).toEqual({ status: "tree" })
  })
})
