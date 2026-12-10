import { describe, expect, test } from "bun:test"
import { Sequentializer } from "./sequentializer"

/** A task that stays pending until `release`. */
function held() {
  let release!: () => void
  const promise = new Promise<void>((resolve) => (release = resolve))
  return { release, task: () => promise }
}

const tick = () => Bun.sleep(0)

describe("Sequentializer", () => {
  test("runs one task at a time, in order", async () => {
    const queue = new Sequentializer()
    const seen: string[] = []
    const first = held()

    const a = queue.run(async () => {
      seen.push("a:start")
      await first.task
      seen.push("a:end")
    })
    const b = queue.run(async () => void seen.push("b"))

    expect(queue.busy()).toBe(true)
    expect(seen).toEqual(["a:start"])
    first.release()
    await Promise.all([a, b])
    expect(seen).toEqual(["a:start", "a:end", "b"])
    expect(queue.busy()).toBe(false)
  })

  test("keeps only the last task that came while one ran", async () => {
    const queue = new Sequentializer()
    const seen: string[] = []
    const first = held()

    const a = queue.run(async () => {
      await first.task
      seen.push("a")
    })
    const b = queue.run(async () => void seen.push("b"))
    const c = queue.run(async () => void seen.push("c"))
    // The dropped task does not hang its caller: it will never run.
    await b

    first.release()
    await Promise.all([a, c])
    expect(seen).toEqual(["a", "c"])
  })

  test("a failing task does not stop the waiting one", async () => {
    const queue = new Sequentializer()
    const seen: string[] = []
    const first = held()

    const a = queue.run(async () => {
      await first.task
      throw new Error("write failed")
    })
    const b = queue.run(async () => void seen.push("b"))
    first.release()

    await expect(a).rejects.toThrow("write failed")
    await b
    expect(seen).toEqual(["b"])
    expect(queue.busy()).toBe(false)
  })

  test("a task started from a finished task queues normally", async () => {
    const queue = new Sequentializer()
    const seen: string[] = []

    await queue.run(async () => {
      seen.push("a")
      void queue.run(async () => void seen.push("b"))
    })
    await tick()
    expect(seen).toEqual(["a", "b"])
  })
})
