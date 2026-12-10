import { usePlugin } from "@opencode/plugin/gui"
import type { definition } from "../definition"

export type TabLabelProps = {
  title: string
  /** The file has unsaved changes: the pencil is filled. */
  modified: boolean
  /** The host's replaceable preview tab: in italics. */
  preview: boolean
}

/** A tab's pencil and name. A deleted file is struck through by the host (`PanelTab.missing`). */
export function TabLabel(props: TabLabelProps) {
  const ctx = usePlugin<typeof definition>()

  return (
    <span style={{ display: "inline-flex", "align-items": "center", gap: "4px", "min-width": 0 }}>
      <span aria-hidden="true" style={{ display: "inline-flex", "flex-shrink": 0 }}>
        <ctx.ui.Icon name={props.modified ? ctx.icons.pencilFilled : "pencil-line"} size="small" />
      </span>
      <span
        style={{
          overflow: "hidden",
          "text-overflow": "ellipsis",
          "white-space": "nowrap",
          "font-style": props.preview ? "italic" : undefined,
        }}
      >
        {props.title}
      </span>
    </span>
  )
}
