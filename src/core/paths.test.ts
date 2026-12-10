import { describe, expect, test } from "bun:test"
import { fileKey, workspacePath } from "./paths"

describe("workspacePath", () => {
  const windows = "C:\\Users\\me\\project"
  const posix = "/home/me/project"

  test("accepts relative paths inside the workspace", () => {
    expect(workspacePath(windows, "src\\index.ts")).toBe("src/index.ts")
    expect(workspacePath(posix, "src/index.ts")).toBe("src/index.ts")
    expect(workspacePath(posix, "./src/../README.md")).toBe("README.md")
    expect(workspacePath(posix, "src//a/./b.ts")).toBe("src/a/b.ts")
  })

  test("accepts absolute paths under the root", () => {
    expect(workspacePath(windows, "C:\\Users\\me\\project\\src\\a.ts")).toBe("src/a.ts")
    expect(workspacePath(windows, "c:/users/ME/Project/src/a.ts")).toBe("src/a.ts")
    expect(workspacePath(windows + "\\", "C:\\Users\\me\\project\\a.ts")).toBe("a.ts")
    expect(workspacePath(posix, "/home/me/project/src/a.ts")).toBe("src/a.ts")
    expect(workspacePath("\\\\server\\share\\project", "//SERVER/share/project/a.ts")).toBe("a.ts")
  })

  test("rejects paths that climb out of the workspace", () => {
    expect(workspacePath(posix, "../secret")).toBeUndefined()
    expect(workspacePath(posix, "src/../../secret")).toBeUndefined()
    expect(workspacePath(windows, "src\\..\\..\\secret")).toBeUndefined()
    expect(workspacePath(windows, "..\\project\\a.ts")).toBeUndefined()
  })

  test("rejects absolute paths elsewhere", () => {
    expect(workspacePath(posix, "/etc/passwd")).toBeUndefined()
    expect(workspacePath(posix, "/home/me/project-other/a.ts")).toBeUndefined()
    expect(workspacePath(posix, "/home/me/project/../other/a.ts")).toBeUndefined()
    expect(workspacePath(posix, "/home/me/Project/a.ts")).toBeUndefined()
    expect(workspacePath(windows, "D:\\Users\\me\\project\\a.ts")).toBeUndefined()
    expect(workspacePath(windows, "C:\\Windows\\win.ini")).toBeUndefined()
    expect(workspacePath(windows, "\\Users\\me\\project\\a.ts")).toBeUndefined()
    expect(workspacePath(windows, "\\\\server\\share\\a.ts")).toBeUndefined()
    expect(workspacePath(posix, "C:\\home\\me\\project\\a.ts")).toBeUndefined()
  })

  test("rejects the workspace itself", () => {
    expect(workspacePath(posix, "")).toBeUndefined()
    expect(workspacePath(posix, ".")).toBeUndefined()
    expect(workspacePath(posix, "src/..")).toBeUndefined()
    expect(workspacePath(posix, "/home/me/project")).toBeUndefined()
  })

  test("rejects drive-relative and namespace paths", () => {
    expect(workspacePath(windows, "C:secret.txt")).toBeUndefined()
    expect(workspacePath(windows, "\\\\?\\C:\\Users\\me\\project\\a.ts")).toBeUndefined()
    expect(workspacePath(windows, "\\\\.\\C:\\Users\\me\\project\\a.ts")).toBeUndefined()
  })

  test("rejects names Windows would reinterpret", () => {
    expect(workspacePath(windows, "src\\.. \\..\\secret")).toBeUndefined()
    expect(workspacePath(windows, "a.txt.")).toBeUndefined()
    expect(workspacePath(windows, "a.txt ")).toBeUndefined()
    expect(workspacePath(windows, "con")).toBeUndefined()
    expect(workspacePath(windows, "src\\NUL.txt")).toBeUndefined()
    expect(workspacePath(windows, "COM1")).toBeUndefined()
    expect(workspacePath(windows, "console.ts")).toBe("console.ts")
  })

  test("rejects NUL characters", () => {
    expect(workspacePath(posix, "a\0.txt")).toBeUndefined()
  })
})

describe("fileKey", () => {
  test("ignores case and separators under a Windows root", () => {
    expect(fileKey("C:\\Users\\me\\project", "SRC\\A.ts")).toEqual({ workspace: "c:/users/me/project", file: "src/a.ts" })
    expect(fileKey("\\\\server\\share\\p", "a.ts")).toEqual({ workspace: "//server/share/p", file: "a.ts" })
  })

  test("keeps case under a POSIX root", () => {
    expect(fileKey("/home/me/project/", "./Src/A.ts")).toEqual({ workspace: "/home/me/project", file: "Src/A.ts" })
    expect(fileKey("/", "a.ts")).toEqual({ workspace: "/", file: "a.ts" })
  })

  test("has no key outside the workspace or without an absolute root", () => {
    expect(fileKey("/home/me/project", "../a.ts")).toBeUndefined()
    expect(fileKey("project", "a.ts")).toBeUndefined()
  })
})
