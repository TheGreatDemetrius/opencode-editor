import { isEditorFile, parseLink, type LinkPath } from "./link-path"

/** The fields of `Link` that routing reads; `Link` itself lives in the GUI API and is not available to the core. */
export type LinkShape = {
  href: string
  origin?: string
  exact?: boolean
  base?: string
}

/**
 * Parses a link this editor opens. Undefined when the link belongs to another handler: another origin, an unsupported
 * scheme, an extension on the stop list, or a bare file name that the app's own plugin looks up.
 */
export function routeLink(link: LinkShape): LinkPath | undefined {
  // A chip of another plugin, e.g. sources, review or the browser: its owner shows it.
  if (link.origin !== undefined && link.origin !== "file") return undefined

  const parsed = parseLink(link.href)
  if (parsed === undefined) return undefined
  if (!isEditorFile(parsed.path)) return undefined

  // A known file (palette, chips), a file comment, a path relative to the document, or a path with a directory.
  if (link.exact === true) return parsed
  if (link.origin === "file") return parsed
  if (link.base !== undefined) return parsed
  if (parsed.path.includes("/")) return parsed

  // A bare name such as `panel.tsx` stays with the app's plugin, which highlights it and offers a picker.
  return undefined
}
