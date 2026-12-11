import { describe, expect, test } from "bun:test"
import { LinkChecks } from "./link-checks"

describe("LinkChecks", () => {
  test("keeps an answer and asks again only after it expires", async () => {
    let time = 0
    let present = true
    let calls = 0
    const checks = new LinkChecks({ ttl: 100, now: () => time })
    const probe = async () => {
      calls++
      return present
    }

    expect(await checks.check("a", probe, () => true)).toBe(true)
    present = false
    time = 50
    expect(await checks.check("a", probe, () => true)).toBe(true)
    expect(calls).toBe(1)

    time = 100
    expect(await checks.check("a", probe, () => true)).toBe(false)
    expect(calls).toBe(2)
  })

  test("asks once for simultaneous checks of one file", async () => {
    let calls = 0
    let finish: ((value: boolean) => void) | undefined
    const checks = new LinkChecks()
    const probe = () => {
      calls++
      return new Promise<boolean>((resolve) => {
        finish = resolve
      })
    }

    const first = checks.check("a", probe, () => true)
    const second = checks.check("a", probe, () => true)
    await Promise.resolve()
    expect(calls).toBe(1)

    finish!(true)
    expect(await first).toBe(true)
    expect(await second).toBe(true)
  })

  test("answers false when the check takes too long", async () => {
    const checks = new LinkChecks({ timeout: 5 })
    expect(await checks.check("a", () => new Promise<boolean>(() => {}), () => true)).toBe(false)
  })

  test("answers false when the check fails", async () => {
    const checks = new LinkChecks()
    expect(
      await checks.check(
        "a",
        () => Promise.reject(new Error("unavailable")),
        () => true,
      ),
    ).toBe(false)
  })

  test("does not keep an answer for a session that was left meanwhile", async () => {
    let calls = 0
    const checks = new LinkChecks()
    const probe = async () => {
      calls++
      return true
    }

    expect(await checks.check("a", probe, () => false)).toBe(false)
    expect(await checks.check("a", probe, () => true)).toBe(true)
    expect(calls).toBe(2)
  })

  test("forgets the oldest answer over the limit", async () => {
    let calls = 0
    const checks = new LinkChecks({ limit: 2 })
    const probe = async () => {
      calls++
      return true
    }

    await checks.check("a", probe, () => true)
    await checks.check("b", probe, () => true)
    await checks.check("c", probe, () => true)
    await checks.check("a", probe, () => true)
    expect(calls).toBe(4)
  })

  test("forgets everything when cleared", async () => {
    let calls = 0
    const checks = new LinkChecks()
    const probe = async () => {
      calls++
      return true
    }

    await checks.check("a", probe, () => true)
    checks.clear()
    await checks.check("a", probe, () => true)
    expect(calls).toBe(2)
  })
})
