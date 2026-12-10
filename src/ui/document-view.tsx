import { usePlugin, type MountedSession } from "@opencode/plugin/gui"
import { Match, Show, Switch, type JSX } from "solid-js"
import type { FileTarget } from "../app/files"
import { editorText, isModified, type DocumentState } from "../core/document"
import { formatSize } from "../core/size"
import type { definition } from "../definition"
import { Editor } from "./editor"
import type { EditorModel } from "./model"
import { barStyle, centerStyle, toolbarStyle } from "./styles"

export type DocumentViewProps = {
  target: FileTarget
  session: MountedSession
  model: EditorModel
  /** Buttons before the path, such as the file tree toggle. */
  leading?: JSX.Element
}

/** A document: the toolbar, then its text in the editor, or a message for a state without text. */
export function DocumentView(props: DocumentViewProps) {
  const ctx = usePlugin<typeof definition>()
  const state = () => props.model.state(props.target.key)
  const key = () => props.target.key

  return (
    <div style={{ display: "flex", "flex-direction": "column", height: "100%", "min-height": 0 }}>
      <Toolbar target={props.target} state={state()} model={props.model} leading={props.leading} />
      <Switch fallback={<Message>{ctx.t("state.notFound")}</Message>}>
        <Match when={!state() || state()!.status === "loading"}>
          <div style={centerStyle}>
            <ctx.ui.Loader size="large" />
          </div>
        </Match>
        <Match when={narrow(state(), "large")}>
          {(large) => (
            <Message
              action={
                <ctx.ui.Button onClick={() => props.model.openLarge(key())}>{ctx.t("state.large.open")}</ctx.ui.Button>
              }
            >
              {ctx.t("state.large", { size: formatSize(large().size) })}
            </Message>
          )}
        </Match>
        <Match when={narrow(state(), "error")}>
          {(error) => (
            <Message
              action={<ctx.ui.Button onClick={() => props.model.retry(key())}>{ctx.t("state.retry")}</ctx.ui.Button>}
            >
              {ctx.t("state.failed", { message: error().message })}
            </Message>
          )}
        </Match>
        <Match when={state()?.status === "readonly" && editorText(state()!) === null}>
          <Message>{ctx.t("state.binary")}</Message>
        </Match>
        <Match when={state() && editorText(state()!) !== null}>
          <Banners target={props.target} state={state()!} model={props.model} />
          <div style={{ flex: 1, "min-height": 0 }}>
            <Editor
              docKey={key()}
              path={props.target.path}
              state={state()!}
              readOnly={state()!.status === "readonly"}
              dark={ctx.appearance.mode() === "dark"}
              font={ctx.appearance.font("mono")}
              label={ctx.t("editor.label", { path: props.target.path })}
              views={props.model.views}
              onEdit={(key, text, undone) => {
                const target = props.target
                if (key === target.key) props.model.edit(props.session, target, text, undone)
              }}
            />
          </div>
        </Match>
      </Switch>
    </div>
  )
}

function Toolbar(props: {
  target: FileTarget
  state: DocumentState | undefined
  model: EditorModel
  leading?: JSX.Element
}) {
  const ctx = usePlugin<typeof definition>()
  const modified = () => !!props.state && isModified(props.state)
  const saving = () => props.state?.status === "saving"
  const deleted = () => props.state?.status === "missing" && editorText(props.state) !== null

  return (
    <div style={toolbarStyle}>
      {props.leading}
      <span
        title={props.target.path}
        style={{
          flex: 1,
          "min-width": 0,
          overflow: "hidden",
          "text-overflow": "ellipsis",
          "white-space": "nowrap",
          "font-size": "13px",
          direction: "rtl",
          "text-align": "left",
        }}
      >
        <bdi>{props.target.path}</bdi>
      </span>
      <Show when={deleted()}>
        <span style={{ "font-size": "12px", color: "var(--text-weak)", "flex-shrink": 0 }}>{ctx.t("toolbar.deleted")}</span>
      </Show>
      <Show when={props.state?.status === "readonly"}>
        <span style={{ "font-size": "12px", color: "var(--text-weak)", "flex-shrink": 0 }}>
          {ctx.t("toolbar.readonly")}
        </span>
      </Show>
      <Show when={modified()}>
        <span
          role="status"
          aria-label={ctx.t("toolbar.modified")}
          title={ctx.t("toolbar.modified")}
          style={{ color: "var(--text-weak)", "flex-shrink": 0 }}
        >
          ●
        </span>
      </Show>
      <ctx.ui.Button
        variant="ghost"
        size="small"
        disabled={!modified() || saving()}
        onClick={() => props.model.revert(props.target)}
      >
        {ctx.t("toolbar.revert")}
      </ctx.ui.Button>
      <ctx.ui.Tooltip value={ctx.t("toolbar.save")} keys={ctx.keybinds.keybind(`${ctx.id}.save`)}>
        <ctx.ui.Button
          variant="ghost"
          size="small"
          disabled={!modified()}
          busy={saving()}
          onClick={() => props.model.save(props.target.key)}
        >
          {ctx.t("toolbar.save")}
        </ctx.ui.Button>
      </ctx.ui.Tooltip>
    </div>
  )
}

/** Lines over the text: why it is read-only, or why the last save failed. */
function Banners(props: { target: FileTarget; state: DocumentState; model: EditorModel }) {
  const ctx = usePlugin<typeof definition>()
  const reason = () => {
    const state = props.state
    if (state.status !== "readonly") return undefined
    return state.reason === "utf-16" ? ctx.t("state.utf16") : ctx.t("state.invalidUtf8")
  }
  const error = () => {
    const state = props.state
    return state.status === "modified" || state.status === "diverged" || state.status === "missing"
      ? state.error
      : undefined
  }

  return (
    <>
      <Show when={reason()}>{(text) => <div style={barStyle}>{text()}</div>}</Show>
      <Show when={error()}>
        {(message) => (
          <div role="alert" style={{ ...barStyle, color: "var(--text-base)", background: "var(--surface-critical-weak)" }}>
            <span style={{ flex: 1, "min-width": 0 }}>{ctx.t("state.saveFailed", { message: message() })}</span>
            <ctx.ui.Button size="small" onClick={() => props.model.save(props.target.key)}>
              {ctx.t("state.retry")}
            </ctx.ui.Button>
          </div>
        )}
      </Show>
    </>
  )
}

function Message(props: { children: JSX.Element; action?: JSX.Element }) {
  return (
    <div style={centerStyle}>
      <span>{props.children}</span>
      {props.action}
    </div>
  )
}

/** The state, when it has the status; for `Match`. */
function narrow<S extends DocumentState["status"]>(state: DocumentState | undefined, status: S) {
  return state?.status === status ? (state as Extract<DocumentState, { status: S }>) : undefined
}
