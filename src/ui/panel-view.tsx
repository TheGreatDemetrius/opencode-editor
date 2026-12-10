import { usePanel, usePlugin, type MountedSession, type PanelTab, type SessionScreen } from "@opencode/plugin/gui"
import { createEffect, createMemo, onCleanup, Show, type JSX } from "solid-js"
import type { FileTarget } from "../app/files"
import { fileTabId } from "../core/tabs"
import type { definition } from "../definition"
import { DocumentView } from "./document-view"
import type { EditorModel } from "./model"
import { centerStyle, toolbarStyle } from "./styles"
import { Tree } from "./tree"

export type PanelViewProps = {
  /** The selected tab. Reactive. */
  tab: () => PanelTab
  /** The routed session. Reactive. */
  session: () => MountedSession
  screen: SessionScreen
  model: EditorModel
}

/** The narrowest the file tree gets, and the room the editor keeps beside it. */
const TREE_MIN = 160
const TREE_DEFAULT = 240
const EDITOR_MIN = 240

/**
 * The panel's one render for every tab. In the side region the file tree stands beside the editor, and can be
 * hidden or resized; in the narrow layout the tree and the editor take turns.
 */
export function PanelView(props: PanelViewProps) {
  const ctx = usePlugin<typeof definition>()
  const panel = usePanel()
  const mobile = () => panel.placement() === "mobile"
  const treeOpen = () => props.model.mobileTree(props.session())
  const setTreeOpen = (open: boolean) => props.model.setMobileTree(props.session(), open)

  const target = createMemo<FileTarget | undefined>(
    () => {
      const session = props.session()
      if (!mobile()) return props.model.target(session, props.tab().id)
      const path = props.model.mobileFile(session)
      return path === undefined ? undefined : props.model.target(session, fileTabId(path))
    },
    undefined,
    { equals: (a, b) => a?.key === b?.key && a?.path === b?.path },
  )

  createEffect(() => {
    const value = target()
    if (value) props.model.open(value)
  })

  createEffect(() => props.model.shown(panel.visible() ? target()?.key : undefined))
  onCleanup(() => props.model.shown(undefined))

  const pick = (path: string, permanent = false) => {
    if (mobile()) {
      props.model.setMobileFile(props.session(), path)
      setTreeOpen(false)
    }
    props.model.pick(props.session(), path, permanent)
  }

  const tree = () => (
    <Tree
      session={props.session()}
      screen={props.screen}
      active={target()?.path}
      onFileClick={pick}
      onFileOpen={(path) => pick(path, true)}
      model={props.model}
    />
  )

  const document = (leading: JSX.Element) => (
    <Show when={target()}>
      {(value) => <DocumentView target={value()} session={props.session()} model={props.model} leading={leading} />}
    </Show>
  )

  const start = (leading?: JSX.Element) => (
    <div style={{ display: "flex", "flex-direction": "column", height: "100%", "min-height": 0 }}>
      <div style={toolbarStyle}>
        {leading}
        <span style={{ flex: 1, "font-size": "13px", "font-weight": 500 }}>{ctx.t("start.title")}</span>
      </div>
      <Show when={!mobile()} fallback={tree()}>
        <div style={centerStyle}>
          <ctx.ui.Icon name="pencil-line" size="large" />
          <span>{ctx.t("start.hint")}</span>
        </div>
      </Show>
    </div>
  )

  const iconButton = (icon: "sidebar" | "menu" | "arrow-left", label: string, onClick: () => void, pressed?: boolean) => (
    <ctx.ui.Tooltip value={label}>
      <ctx.ui.IconButton icon={icon} label={label} pressed={pressed} onClick={onClick} />
    </ctx.ui.Tooltip>
  )

  const wide = () => {
    let row: HTMLDivElement | undefined
    let list: HTMLDivElement | undefined
    let drag: { x: number; width: number; max: number; sign: number } | undefined

    // The start tab always shows the tree: it is how a file is chosen.
    const showTree = () => !target() || panel.sidebar.opened()
    const toggle = () =>
      iconButton(
        "sidebar",
        panel.sidebar.opened() ? ctx.t("files.hide") : ctx.t("files.show"),
        () => panel.sidebar.toggle(),
        panel.sidebar.opened(),
      )

    const begin = (event: PointerEvent & { currentTarget: HTMLDivElement }) => {
      if (event.button !== 0 || !row || !list) return
      event.preventDefault()
      event.currentTarget.setPointerCapture(event.pointerId)
      const rtl = getComputedStyle(row).direction === "rtl"
      // Moving toward the editor widens the tree, whichever side it is on.
      const sign = (panel.sidebar.side() === "start" ? 1 : -1) * (rtl ? -1 : 1)
      drag = { x: event.clientX, width: list.clientWidth, max: Math.max(TREE_MIN, row.clientWidth - EDITOR_MIN), sign }
    }
    const move = (event: PointerEvent) => {
      if (!drag) return
      const width = drag.width + (event.clientX - drag.x) * drag.sign
      panel.sidebar.resize(Math.round(Math.min(drag.max, Math.max(TREE_MIN, width))))
    }
    const end = () => {
      drag = undefined
    }

    return (
      <div
        ref={row}
        style={{
          display: "flex",
          height: "100%",
          "min-height": 0,
          "flex-direction": panel.sidebar.side() === "end" ? "row-reverse" : "row",
        }}
      >
        <Show when={showTree()}>
          <div
            ref={list}
            style={{
              width: `${panel.sidebar.width()}px`,
              "max-width": `calc(100% - ${EDITOR_MIN}px)`,
              "min-width": `${TREE_MIN}px`,
              "flex-shrink": 0,
              display: "flex",
              "flex-direction": "column",
              [panel.sidebar.side() === "start" ? "border-inline-end" : "border-inline-start"]:
                "1px solid var(--border-weak-base)",
            }}
          >
            {tree()}
          </div>
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label={ctx.t("files.resize")}
            style={{ width: "6px", "margin-inline": "-3px", cursor: "col-resize", "z-index": 1, "flex-shrink": 0 }}
            onPointerDown={begin}
            onPointerMove={move}
            onPointerUp={end}
            onPointerCancel={end}
            onLostPointerCapture={end}
            onDblClick={() => panel.sidebar.resize(TREE_DEFAULT)}
          />
        </Show>
        <div style={{ flex: 1, "min-width": 0, display: "flex", "flex-direction": "column" }}>
          <Show when={target()} fallback={start()}>
            {document(toggle())}
          </Show>
        </div>
      </div>
    )
  }

  const narrow = () => {
    const showTree = () => !target() || treeOpen()
    const back = () => iconButton("arrow-left", ctx.t("files.back"), () => setTreeOpen(false))

    return (
      <Show
        when={showTree()}
        fallback={document(iconButton("menu", ctx.t("files.show"), () => setTreeOpen(true)))}
      >
        {start(target() ? back() : undefined)}
      </Show>
    )
  }

  return (
    // The scope of the Save command's key.
    <div data-opencode-editor="" style={{ height: "100%", "min-height": 0 }}>
      <Show when={mobile()} fallback={wide()}>
        {narrow()}
      </Show>
    </div>
  )
}
