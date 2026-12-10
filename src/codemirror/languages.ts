import { css } from "@codemirror/lang-css"
import { html } from "@codemirror/lang-html"
import { javascript } from "@codemirror/lang-javascript"
import { json } from "@codemirror/lang-json"
import { markdown } from "@codemirror/lang-markdown"
import type { Extension } from "@codemirror/state"

const LANGUAGES: Record<string, () => Extension> = {
  js: () => javascript({ jsx: true }),
  mjs: () => javascript({ jsx: true }),
  cjs: () => javascript({ jsx: true }),
  jsx: () => javascript({ jsx: true }),
  ts: () => javascript({ typescript: true }),
  mts: () => javascript({ typescript: true }),
  cts: () => javascript({ typescript: true }),
  tsx: () => javascript({ typescript: true, jsx: true }),
  json: json,
  jsonc: json,
  md: markdown,
  markdown: markdown,
  html: html,
  htm: html,
  css: css,
}

/** The highlighting for a file, by its extension; none for plain text. */
export function languageFor(path: string): Extension {
  const name = path.slice(path.lastIndexOf("/") + 1)
  const dot = name.lastIndexOf(".")
  const language = dot > 0 ? LANGUAGES[name.slice(dot + 1).toLowerCase()] : undefined

  return language ? language() : []
}
