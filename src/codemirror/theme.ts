import { HighlightStyle, syntaxHighlighting } from "@codemirror/language"
import { EditorView } from "@codemirror/view"
import { tags } from "@lezer/highlight"
import type { Extension } from "@codemirror/state"

/**
 * The editor's look, from the app's theme variables, so it follows the user's theme in light and dark mode. The font
 * comes from `--editor-font` on an enclosing element: the user's monospace font.
 */
const theme = EditorView.theme({
  "&": {
    height: "100%",
    color: "var(--text-base)",
    backgroundColor: "var(--background-stronger)",
    fontSize: "13px",
  },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": {
    fontFamily: "var(--editor-font, var(--font-family-mono))",
    lineHeight: "1.6",
  },
  ".cm-content": { caretColor: "var(--text-strong)" },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--text-strong)" },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection":
    { backgroundColor: "var(--surface-interactive-weak)" },
  ".cm-activeLine": { backgroundColor: "var(--surface-raised-base)" },
  ".cm-gutters": {
    backgroundColor: "var(--background-stronger)",
    color: "var(--text-weaker)",
    border: "none",
  },
  ".cm-activeLineGutter": { backgroundColor: "transparent", color: "var(--text-base)" },
  ".cm-lineNumbers .cm-gutterElement": { padding: "0 12px 0 16px" },
  ".cm-searchMatch": {
    backgroundColor: "var(--surface-warning-weak)",
    outline: "1px solid var(--border-warning-base)",
  },
  ".cm-searchMatch.cm-searchMatch-selected": { backgroundColor: "var(--surface-warning-strong)" },
  ".cm-selectionMatch": { backgroundColor: "var(--surface-raised-base-hover)" },
  "&.cm-focused .cm-matchingBracket": { backgroundColor: "var(--surface-raised-base-active)" },
  ".cm-panels": {
    backgroundColor: "var(--background-base)",
    color: "var(--text-base)",
  },
  ".cm-panels.cm-panels-top": { borderBottom: "1px solid var(--border-weak-base)" },
  ".cm-panel.cm-search": { padding: "6px 8px", fontFamily: "inherit", fontSize: "12px" },
  ".cm-panel.cm-search input, .cm-panel.cm-search button": { fontSize: "12px" },
  ".cm-textfield": {
    backgroundColor: "var(--surface-inset-base)",
    color: "var(--text-base)",
    border: "1px solid var(--border-base)",
    borderRadius: "4px",
  },
  ".cm-button": {
    backgroundImage: "none",
    backgroundColor: "var(--surface-raised-base)",
    color: "var(--text-base)",
    border: "1px solid var(--border-base)",
    borderRadius: "4px",
  },
  ".cm-panel.cm-search [name=close]": { color: "var(--text-weak)" },
})

const highlight = HighlightStyle.define([
  { tag: [tags.keyword, tags.modifier, tags.controlKeyword, tags.moduleKeyword], color: "var(--syntax-keyword)" },
  { tag: [tags.operator, tags.operatorKeyword], color: "var(--syntax-operator)" },
  { tag: [tags.string, tags.special(tags.string), tags.character], color: "var(--syntax-string)" },
  { tag: [tags.regexp, tags.escape], color: "var(--syntax-regexp)" },
  { tag: [tags.number, tags.bool, tags.null, tags.atom], color: "var(--syntax-primitive)" },
  { tag: [tags.comment, tags.meta], color: "var(--syntax-comment)" },
  { tag: [tags.typeName, tags.className, tags.namespace, tags.tagName], color: "var(--syntax-type)" },
  { tag: [tags.propertyName, tags.attributeName], color: "var(--syntax-property)" },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], color: "var(--syntax-object)" },
  { tag: [tags.definition(tags.variableName), tags.variableName], color: "var(--syntax-variable)" },
  { tag: [tags.constant(tags.variableName), tags.standard(tags.variableName), tags.self], color: "var(--syntax-constant)" },
  { tag: [tags.punctuation, tags.bracket, tags.separator], color: "var(--syntax-punctuation)" },
  { tag: tags.heading, color: "var(--syntax-keyword)", fontWeight: "600" },
  { tag: tags.strong, fontWeight: "600" },
  { tag: tags.emphasis, fontStyle: "italic" },
  { tag: tags.strikethrough, textDecoration: "line-through" },
  { tag: [tags.link, tags.url], color: "var(--syntax-info)", textDecoration: "underline" },
  { tag: tags.invalid, color: "var(--syntax-critical)" },
])

/** The theme for light (`dark` false) or dark mode. */
export function editorTheme(dark: boolean): Extension {
  return [theme, EditorView.darkTheme.of(dark), syntaxHighlighting(highlight)]
}
