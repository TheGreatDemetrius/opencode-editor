/** Shared inline styles of the panel. Colors come from the app's theme variables. */

export const toolbarStyle = {
  display: "flex",
  "align-items": "center",
  gap: "6px",
  "min-height": "40px",
  padding: "4px 8px",
  "border-bottom": "1px solid var(--border-weak-base)",
  "flex-shrink": 0,
} as const

/** A line of information over the text. */
export const barStyle = {
  display: "flex",
  "align-items": "center",
  gap: "8px",
  padding: "6px 12px",
  "font-size": "12px",
  color: "var(--text-weak)",
  "border-bottom": "1px solid var(--border-weak-base)",
  "flex-shrink": 0,
} as const

/** A message in the middle of the panel. */
export const centerStyle = {
  flex: 1,
  display: "flex",
  "flex-direction": "column",
  "align-items": "center",
  "justify-content": "center",
  gap: "10px",
  padding: "16px",
  "font-size": "13px",
  color: "var(--text-weak)",
  "text-align": "center",
} as const
