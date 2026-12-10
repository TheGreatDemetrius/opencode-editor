/**
 * Runs one task at a time, as VS Code's task sequentializer does for writes of one file: a task that comes while
 * another runs waits, and only the last waiting task is kept. An earlier waiting task is dropped instead of run,
 * since the newer task writes the latest text anyway.
 */
export class Sequentializer {
  #running = false
  #waiting: { task: () => Promise<void>; settle: (error?: unknown) => void } | undefined

  /** Whether a task runs now, or one waits for the running task to end. */
  busy(): boolean {
    return this.#running || this.#waiting !== undefined
  }

  /**
   * Runs a task, or queues it behind the running one. The returned promise settles when the task ends; a task that a
   * newer one drops settles at once, as it will not run.
   */
  run(task: () => Promise<void>): Promise<void> {
    if (!this.#running) return this.#start(task)

    // As in VS Code, the newer task replaces the waiting one: the text written next is the latest anyway.
    this.#waiting?.settle()
    return new Promise<void>((resolve, reject) => {
      this.#waiting = { task, settle: (error) => (error === undefined ? resolve() : reject(error)) }
    })
  }

  async #start(task: () => Promise<void>): Promise<void> {
    this.#running = true
    try {
      await task()
    } finally {
      this.#running = false
      const waiting = this.#waiting
      this.#waiting = undefined
      if (waiting) void this.#start(waiting.task).then(waiting.settle, (error) => waiting.settle(error))
    }
  }
}
