/**
 * Remembers whether link targets exist, so `LinkHandler.exists` asks the server once per file and does not flood it
 * with a request for every path a message renders. Asking the server is a directory listing, never a read.
 */

export type LinkChecksOptions = {
  /** How long an answer is kept. Defaults to 30 seconds. */
  ttl?: number
  /** How many answers are kept. Defaults to 500. */
  limit?: number
  /** How long a check may take before it answers false. Defaults to 5 seconds. */
  timeout?: number
  /** The clock, for tests. Defaults to `Date.now`. */
  now?: () => number
}

type Entry = {
  value: boolean
  at: number
}

/**
 * A cache of link checks with one request per key at a time. `stillCurrent` is asked after the answer arrives: a
 * check that finishes after the routed session changed is not cached, so it cannot make a link look present in a
 * workspace that never had it.
 */
export class LinkChecks {
  readonly #ttl: number
  readonly #limit: number
  readonly #timeout: number
  readonly #now: () => number
  readonly #cache = new Map<string, Entry>()
  readonly #pending = new Map<string, Promise<boolean | undefined>>()

  constructor(options: LinkChecksOptions = {}) {
    this.#ttl = options.ttl ?? 30_000
    this.#limit = options.limit ?? 500
    this.#timeout = options.timeout ?? 5_000
    this.#now = options.now ?? Date.now
  }

  /**
   * Whether the target of `key` exists, asking `probe` at most once at a time. `stillCurrent` tells whether the
   * answer still belongs to the routed session; when it does not, the answer is false and is not kept.
   */
  async check(key: string, probe: () => Promise<boolean>, stillCurrent: () => boolean): Promise<boolean> {
    const cached = this.#cache.get(key)
    if (cached) {
      if (this.#now() - cached.at < this.#ttl) return cached.value
      this.#cache.delete(key)
    }

    let pending = this.#pending.get(key)
    if (!pending) {
      pending = this.#run(probe).then((value) => {
        if (this.#pending.get(key) === pending) this.#pending.delete(key)
        return value
      })
      this.#pending.set(key, pending)
    }

    const value = await pending
    if (value === undefined || !stillCurrent()) return false
    this.#remember(key, value)
    return value
  }

  /** Drops every answer and every request in flight; its answer will be ignored. */
  clear(): void {
    this.#cache.clear()
    this.#pending.clear()
  }

  /** Runs a probe, turning a failure or a timeout into no answer. */
  #run(probe: () => Promise<boolean>): Promise<boolean | undefined> {
    return new Promise((resolve) => {
      let settled = false
      const finish = (value: boolean | undefined) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve(value)
      }
      const timer = setTimeout(() => finish(undefined), this.#timeout)
      Promise.resolve()
        .then(probe)
        .then(
          (value) => finish(value),
          () => finish(undefined),
        )
    })
  }

  /** Keeps an answer, dropping expired ones first and then the oldest until the limit holds. */
  #remember(key: string, value: boolean): void {
    const at = this.#now()
    for (const [other, entry] of this.#cache) {
      if (at - entry.at >= this.#ttl) this.#cache.delete(other)
    }
    this.#cache.delete(key)
    this.#cache.set(key, { value, at })
    while (this.#cache.size > this.#limit) {
      const oldest = this.#cache.keys().next()
      if (oldest.done) break
      this.#cache.delete(oldest.value)
    }
  }
}
