import { usePlugin, type MountedSession, type SessionScreen } from "@opencode/plugin/gui"
import { FileTree } from "@opencode/plugin/gui/file"
import { Show } from "solid-js"
import { Dynamic } from "solid-js/web"
import { centerStyle } from "./styles"

export type TreeProps = {
  session: MountedSession
  screen: SessionScreen
  /** The file on screen, highlighted. */
  active?: string
  onFileClick: (path: string) => void
}

/**
 * The whole workspace, in the app's own file tree. `allowed` is declared required, but the tree shows the live
 * workspace when it is undefined; this may break with an update of OpenCode.
 */
const WHOLE_WORKSPACE = undefined as unknown as readonly string[]

export function Tree(props: TreeProps) {
  const ctx = usePlugin()
  const tree = () => {
    const live = ctx.use(FileTree)()
    return live.status === "active" ? live.value : undefined
  }

  return (
    <div style={{ flex: 1, "min-height": 0, "overflow-y": "auto", padding: "4px" }} data-scrollable="true">
      <Show when={tree()} fallback={<div style={centerStyle}>{ctx.t("files.unavailable")}</div>}>
        {(tree) => (
          <Dynamic
            component={tree().Tree}
            session={props.session}
            screen={props.screen}
            allowed={WHOLE_WORKSPACE}
            active={props.active}
            onFileClick={props.onFileClick}
          />
        )}
      </Show>
    </div>
  )
}
