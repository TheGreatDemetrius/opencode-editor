import { usePlugin, type MountedSession, type SessionScreen } from "@opencode/plugin/gui"
import { FileTree } from "@opencode/plugin/gui/file"
import { createEffect, createMemo, createSignal, Match, on, Show, Switch, untrack } from "solid-js"
import { Dynamic } from "solid-js/web"
import type { FileSearchFailure } from "../core/file-search"
import { highlightedFile, stepFile } from "../core/highlight"
import type { EditorModel } from "./model"
import { centerStyle } from "./styles"

export type TreeProps = {
  session: MountedSession
  screen: SessionScreen
  /** The file on screen, highlighted. */
  active?: string
  onFileClick: (path: string) => void
  /** The user pressed Enter on a filtered result: opens the file to keep. */
  onFileOpen: (path: string) => void
  model: EditorModel
}

/**
 * The whole workspace, in the app's own file tree, under a filter field like the app's "Open file" tab. `allowed` is
 * declared required, but the tree shows the live workspace when it is undefined; this may break with an update of
 * OpenCode.
 */
const WHOLE_WORKSPACE = undefined as unknown as readonly string[]

export function Tree(props: TreeProps) {
  const ctx = usePlugin()
  const [explicit, setExplicit] = createSignal<string>()
  const tree = () => {
    const live = ctx.use(FileTree)()
    return live.status === "active" ? live.value : undefined
  }

  const view = () => props.model.filterView(props.session)
  const query = () => props.model.filter(props.session)
  const results = createMemo(() => {
    const value = view()
    return value.status === "results" ? value : undefined
  })
  const failure = createMemo(() => {
    const value = view()
    return value.status === "error" ? value.failure : undefined
  })
  // Only current results take a pick: the previous query's stay visible while the next one loads.
  const files = createMemo(() => {
    const value = results()
    return value && !value.stale ? value.files : []
  })
  const highlighted = createMemo(() => highlightedFile(files(), explicit()))

  // The search runs again when its workspace or server changes.
  createEffect(() => {
    void props.session.server.id
    void props.session.server.connected
    void props.session.directory
    untrack(() => props.model.syncFilter(props.session))
  })

  createEffect(
    on(
      () => props.session.key,
      () => setExplicit(undefined),
      { defer: true },
    ),
  )

  const failureText = (failure: FileSearchFailure) =>
    failure.type === "timeout" ? ctx.t("files.search.timeout") : failure.message

  const clear = () => {
    setExplicit(undefined)
    props.model.setFilter(props.session, "")
  }

  const filterKeys = (event: KeyboardEvent) => {
    if (event.isComposing) return

    if (event.key === "Escape" && query()) {
      event.preventDefault()
      clear()
      return
    }

    const values = files()
    if (values.length === 0) return

    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault()
      setExplicit(stepFile(values, highlighted(), event.key === "ArrowDown" ? 1 : -1))
      return
    }

    if (event.key === "Enter") {
      const target = highlighted() ?? values[0]
      if (target === undefined) return
      event.preventDefault()
      props.onFileOpen(target)
    }
  }

  const filter = () => (
    <div
      style={{
        display: "flex",
        "align-items": "center",
        gap: "6px",
        padding: "8px 8px 4px",
        "flex-shrink": 0,
      }}
    >
      <span style={{ display: "flex", "flex-shrink": 0, color: "var(--text-weak)" }}>
        <ctx.ui.Icon name="magnifying-glass" size="small" />
      </span>
      <div style={{ flex: 1, "min-width": 0 }} onKeyDown={filterKeys}>
        <ctx.ui.TextInput
          type="search"
          value={query()}
          onInput={(value) => {
            setExplicit(undefined)
            props.model.setFilter(props.session, value)
          }}
          label={ctx.t("files.filter")}
          placeholder={ctx.t("files.filter")}
          class="w-full"
        />
      </div>
      <Show when={query()}>
        <ctx.ui.IconButton
          icon="close-small"
          label={ctx.t("files.filter.clear")}
          size="small"
          onClick={clear}
        />
      </Show>
    </div>
  )

  return (
    <div style={{ display: "flex", "flex-direction": "column", flex: 1, "min-height": 0 }}>
      {filter()}
      <div style={{ flex: 1, "min-height": 0, "overflow-y": "auto", padding: "4px" }} data-scrollable="true">
        <Show when={tree()} fallback={<div style={centerStyle}>{ctx.t("files.unavailable")}</div>}>
          {(tree) => (
            <Switch
              fallback={
                <Dynamic
                  component={tree().Tree}
                  session={props.session}
                  screen={props.screen}
                  allowed={WHOLE_WORKSPACE}
                  active={props.active}
                  onFileClick={props.onFileClick}
                />
              }
            >
              <Match when={view().status === "loading"}>
                <div style={centerStyle}>
                  <ctx.ui.Loader size="large" />
                  <span>{ctx.t("files.search.loading")}</span>
                </div>
              </Match>
              <Match when={view().status === "offline"}>
                <div style={centerStyle}>{ctx.t("files.search.offline")}</div>
              </Match>
              <Match when={failure()}>
                {(value) => (
                  <div style={centerStyle}>
                    <span style={{ "font-weight": 500, color: "var(--text-base)" }}>{ctx.t("files.search.failed")}</span>
                    <span>{failureText(value())}</span>
                    <ctx.ui.Button onClick={() => props.model.retryFilter(props.session)}>
                      {ctx.t("state.retry")}
                    </ctx.ui.Button>
                  </div>
                )}
              </Match>
              <Match when={results()}>
                {(value) => (
                  <Show
                    when={value().files.length > 0}
                    fallback={<div style={centerStyle}>{ctx.t("files.search.empty")}</div>}
                  >
                    <div
                      style={{
                        opacity: value().stale ? 0.6 : undefined,
                        "pointer-events": value().stale ? "none" : undefined,
                      }}
                      inert={value().stale || undefined}
                      aria-busy={value().stale || undefined}
                    >
                      <Dynamic
                        component={tree().List}
                        session={props.session}
                        screen={props.screen}
                        files={value().files}
                        active={props.active}
                        highlighted={highlighted()}
                        onFileClick={(path) => {
                          setExplicit(path)
                          props.onFileClick(path)
                        }}
                      />
                    </div>
                  </Show>
                )}
              </Match>
            </Switch>
          )}
        </Show>
      </div>
    </div>
  )
}
