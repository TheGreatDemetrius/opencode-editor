import { describe, expect, test } from "bun:test"
import { isEditorFile, parseLink, resolveLinkPath } from "./link-path"

const windows = "C:\\Users\\me\\project"
const posix = "/home/me/project"

describe("parseLink", () => {
  test("reads relative and absolute paths", () => {
    expect(parseLink("src/foo.ts")).toEqual({ path: "src/foo.ts" })
    expect(parseLink("./src/foo.ts")).toEqual({ path: "./src/foo.ts" })
    expect(parseLink("src\\foo.ts")).toEqual({ path: "src/foo.ts" })
    expect(parseLink("/home/me/src/foo.ts")).toEqual({ path: "/home/me/src/foo.ts" })
    expect(parseLink("C:\\work\\src\\foo.ts")).toEqual({ path: "C:/work/src/foo.ts" })
    expect(parseLink(" \\\\server\\share\\a.ts ")).toEqual({ path: "//server/share/a.ts" })
  })

  test("reads a line and a column", () => {
    expect(parseLink("src/foo.ts:42")).toEqual({ path: "src/foo.ts", line: 42 })
    expect(parseLink("src/foo.ts:42:7")).toEqual({ path: "src/foo.ts", line: 42, column: 7 })
    expect(parseLink("src/foo.ts#L42")).toEqual({ path: "src/foo.ts", line: 42 })
    expect(parseLink("src/foo.ts#L42C7")).toEqual({ path: "src/foo.ts", line: 42, column: 7 })
    expect(parseLink("C:\\work\\src\\foo.ts:42:7")).toEqual({ path: "C:/work/src/foo.ts", line: 42, column: 7 })
    expect(parseLink("src/foo.ts#l42c7")).toEqual({ path: "src/foo.ts", line: 42, column: 7 })
  })

  test("reads file links", () => {
    expect(parseLink("file:///C:/work/src/foo.ts#L42C7")).toEqual({
      path: "C:/work/src/foo.ts",
      line: 42,
      column: 7,
    })
    expect(parseLink("file:///C:/work/src/foo.ts:42:7")).toEqual({
      path: "C:/work/src/foo.ts",
      line: 42,
      column: 7,
    })
    expect(parseLink("file://localhost/home/me/a%20b.ts")).toEqual({ path: "/home/me/a b.ts" })
    expect(parseLink("file://server/share/a.ts")).toEqual({ path: "//server/share/a.ts" })
    expect(parseLink("file:/C:/work/a.ts")).toEqual({ path: "C:/work/a.ts" })
    expect(parseLink("file:///C:/work/a%5Cb.ts")).toEqual({ path: "C:/work/a/b.ts" })
    expect(parseLink("file:///home/me/a%20b.ts?raw=1")).toEqual({ path: "/home/me/a b.ts" })
  })

  test("does not take an encoded hash for a line suffix", () => {
    expect(parseLink("file:///C:/work/a.ts%23L42")).toEqual({ path: "C:/work/a.ts#L42" })
  })

  test("leaves ranges to the app's own handler", () => {
    expect(parseLink("src/foo.ts:42-50")).toBeUndefined()
    expect(parseLink("src/foo.ts#L42-L50")).toBeUndefined()
    expect(parseLink("file:///C:/work/a.ts#L42-L50")).toBeUndefined()
  })

  test("rejects other schemes and anchors without a path", () => {
    expect(parseLink("https://example.com/a.ts")).toBeUndefined()
    expect(parseLink("http://example.com/a.ts")).toBeUndefined()
    expect(parseLink("mailto:me@example.com")).toBeUndefined()
    expect(parseLink("tel:+123")).toBeUndefined()
    expect(parseLink("data:text/plain,hello")).toBeUndefined()
    expect(parseLink("skill://review")).toBeUndefined()
    expect(parseLink("#section")).toBeUndefined()
    expect(parseLink("?query=1")).toBeUndefined()
  })

  test("keeps a drive-relative path and invalid positions as written", () => {
    expect(parseLink("C:42")).toEqual({ path: "C:42" })
    expect(parseLink("foo.ts:0")).toEqual({ path: "foo.ts:0" })
    expect(parseLink("foo.ts:42:0")).toEqual({ path: "foo.ts:42:0" })
    expect(parseLink("foo.ts:1000001")).toEqual({ path: "foo.ts:1000001" })
    expect(parseLink("foo.ts#L0")).toEqual({ path: "foo.ts#L0" })
  })

  test("rejects empty, too long and control-character text", () => {
    expect(parseLink("")).toBeUndefined()
    expect(parseLink("   ")).toBeUndefined()
    expect(parseLink("a".repeat(4097))).toBeUndefined()
    expect(parseLink("a\0b.ts")).toBeUndefined()
    expect(parseLink("a\nb.ts")).toBeUndefined()
    expect(parseLink("a\tb.ts")).toBeUndefined()
    expect(parseLink("src/foo.ts\0")).toBeUndefined()
  })
})

describe("resolveLinkPath", () => {
  test("resolves relative paths from the workspace root", () => {
    expect(resolveLinkPath(posix, undefined, "src/foo.ts")).toBe("src/foo.ts")
    expect(resolveLinkPath(posix, undefined, "./src/foo.ts")).toBe("src/foo.ts")
    expect(resolveLinkPath(windows, undefined, "src\\foo.ts")).toBe("src/foo.ts")
  })

  test("accepts absolute paths inside the workspace", () => {
    expect(resolveLinkPath(windows, undefined, "C:\\Users\\me\\project\\src\\foo.ts")).toBe("src/foo.ts")
    expect(resolveLinkPath(windows, undefined, "C:/Users/me/project/src/foo.ts")).toBe("src/foo.ts")
    expect(resolveLinkPath(posix, undefined, "/home/me/project/src/foo.ts")).toBe("src/foo.ts")
    expect(resolveLinkPath("\\\\server\\share\\project", undefined, "//server/share/project/a.ts")).toBe("a.ts")
  })

  test("resolves relative paths from the link's base", () => {
    expect(resolveLinkPath(windows, "src/app", "../core/x.ts")).toBe("src/core/x.ts")
    expect(resolveLinkPath(windows, "src/app/", "x.ts")).toBe("src/app/x.ts")
    expect(resolveLinkPath(windows, "./src/app", "x.ts")).toBe("src/app/x.ts")
    expect(resolveLinkPath(windows, "src\\app", "x.ts")).toBe("src/app/x.ts")
  })

  test("takes an empty base as the workspace root", () => {
    expect(resolveLinkPath(windows, "", "x.ts")).toBe("x.ts")
    expect(resolveLinkPath(windows, ".", "x.ts")).toBe("x.ts")
    expect(resolveLinkPath(windows, "./", "x.ts")).toBe("x.ts")
  })

  test("rejects paths outside the workspace", () => {
    expect(resolveLinkPath(windows, undefined, "../secret")).toBeUndefined()
    expect(resolveLinkPath(windows, "src/app", "../../../secret")).toBeUndefined()
    expect(resolveLinkPath(windows, undefined, "D:\\work\\a.ts")).toBeUndefined()
    expect(resolveLinkPath(posix, undefined, "/etc/passwd")).toBeUndefined()
    expect(resolveLinkPath(windows, "../other", "x.ts")).toBeUndefined()
  })

  test("rejects home-relative, drive-relative and namespace paths", () => {
    expect(resolveLinkPath(windows, undefined, "~")).toBeUndefined()
    expect(resolveLinkPath(windows, undefined, "~/a.ts")).toBeUndefined()
    expect(resolveLinkPath(windows, undefined, "~\\a.ts")).toBeUndefined()
    expect(resolveLinkPath(windows, undefined, "C:foo")).toBeUndefined()
    expect(resolveLinkPath(windows, undefined, "\\\\?\\C:\\Users\\me\\project\\a.ts")).toBeUndefined()
    expect(resolveLinkPath(windows, undefined, "\\\\server\\share\\a.ts")).toBeUndefined()
  })
})

describe("isEditorFile", () => {
  test("accepts text files and files without an extension", () => {
    expect(isEditorFile("src/app.ts")).toBe(true)
    expect(isEditorFile("src/app.TS")).toBe(true)
    expect(isEditorFile("README.md")).toBe(true)
    expect(isEditorFile("package.json")).toBe(true)
    expect(isEditorFile("Makefile")).toBe(true)
    expect(isEditorFile("Dockerfile")).toBe(true)
    expect(isEditorFile(".env")).toBe(true)
    expect(isEditorFile("config/.env.local")).toBe(true)
  })

  test("leaves media, archives, documents, binaries and HTML to the app's file plugin", () => {
    for (const path of [
      "logo.png",
      "photo.JPG",
      "icon.svg",
      "clip.mp4",
      "sound.mp3",
      "font.woff2",
      "archive.zip",
      "bundle.tar.gz",
      "manual.pdf",
      "word.docx",
      "sheet.xlsx",
      "tool.exe",
      "library.dll",
      "module.wasm",
      "data.sqlite",
      "index.html",
      "index.HTM",
    ]) {
      expect(isEditorFile(path)).toBe(false)
    }
  })
})
