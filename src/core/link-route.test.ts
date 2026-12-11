import { describe, expect, test } from "bun:test"
import { routeLink } from "./link-route"

describe("routeLink", () => {
  test("leaves links of another origin to their owner", () => {
    expect(routeLink({ href: "msg_01ABC", origin: "sources" })).toBeUndefined()
    expect(routeLink({ href: "src/app/panel.tsx", origin: "review" })).toBeUndefined()
    expect(routeLink({ href: "tab_1#el", origin: "browser" })).toBeUndefined()
  })

  test("takes a file comment and a known file", () => {
    expect(routeLink({ href: "src/app/panel.tsx", origin: "file" })).toEqual({ path: "src/app/panel.tsx" })
    expect(routeLink({ href: "panel.tsx", exact: true })).toEqual({ path: "panel.tsx" })
    expect(routeLink({ href: "panel.tsx", base: "src/app" })).toEqual({ path: "panel.tsx" })
  })

  test("takes a path with a directory", () => {
    expect(routeLink({ href: "src/app/panel.tsx" })).toEqual({ path: "src/app/panel.tsx" })
  })

  test("reads a line and a column", () => {
    expect(routeLink({ href: "src/app/panel.tsx:42:7" })).toEqual({ path: "src/app/panel.tsx", line: 42, column: 7 })
    expect(routeLink({ href: "src\\app\\panel.tsx:42" })).toEqual({ path: "src/app/panel.tsx", line: 42 })
    expect(routeLink({ href: "file:///C:/work/src/a.ts#L42C7" })).toEqual({
      path: "C:/work/src/a.ts",
      line: 42,
      column: 7,
    })
  })

  test("takes an artifact path; priority, not match, settles the conflict", () => {
    expect(routeLink({ href: "/api/experimental/artifacts/art_x/view/app.js" })).toEqual({
      path: "/api/experimental/artifacts/art_x/view/app.js",
    })
  })

  test("leaves bare names to the app's own plugin", () => {
    expect(routeLink({ href: "panel.tsx" })).toBeUndefined()
    expect(routeLink({ href: "panel.tsx:42" })).toBeUndefined()
    expect(routeLink({ href: "Makefile" })).toBeUndefined()
    expect(routeLink({ href: ".env" })).toBeUndefined()
  })

  test("rejects other schemes", () => {
    expect(routeLink({ href: "https://example.com/a.ts" })).toBeUndefined()
    expect(routeLink({ href: "mailto:a@b.c" })).toBeUndefined()
    expect(routeLink({ href: "workspace://x" })).toBeUndefined()
    expect(routeLink({ href: "artifact://art_x/a" })).toBeUndefined()
    expect(routeLink({ href: "skill://foo" })).toBeUndefined()
  })

  test("leaves line ranges to the app's own handler", () => {
    expect(routeLink({ href: "src/a.ts:42-50" })).toBeUndefined()
    expect(routeLink({ href: "src/a.ts#L42-L50" })).toBeUndefined()
  })

  test("leaves extensions on the stop list to the app's own handler", () => {
    expect(routeLink({ href: "src/logo.png" })).toBeUndefined()
    expect(routeLink({ href: "logo.png" })).toBeUndefined()
  })
})
