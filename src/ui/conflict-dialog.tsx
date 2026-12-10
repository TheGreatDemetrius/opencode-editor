import { usePlugin } from "@opencode/plugin/gui"
import { onCleanup } from "solid-js"
import type { ConflictChoice } from "../app/documents"
import type { definition } from "../definition"

/** Asks what to do on **Save** when the file changed on disk. Closing it any other way cancels the save. */
export function ConflictDialog(props: { name: string; done: (choice: ConflictChoice) => void }) {
  const ctx = usePlugin<typeof definition>()
  // Escape and a click outside only dispose the dialog. After a button, this answer comes too late to count.
  onCleanup(() => props.done(undefined))

  return (
    <ctx.ui.Dialog
      title={ctx.t("conflict.title")}
      description={ctx.t("conflict.description", { name: props.name })}
      footer={
        <>
          <ctx.ui.Button variant="ghost" onClick={() => props.done("revert")}>
            {ctx.t("toolbar.revert")}
          </ctx.ui.Button>
          <ctx.ui.Button onClick={() => props.done("overwrite")}>{ctx.t("conflict.overwrite")}</ctx.ui.Button>
        </>
      }
    />
  )
}
