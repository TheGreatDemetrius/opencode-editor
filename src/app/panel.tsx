import { Panel, type MountedSession, type PanelTab, type SessionRef, type SetupContext } from "@opencode/plugin/gui"
import { createSignal } from "solid-js"
import { isModified } from "../core/document"
import { workspacePath } from "../core/paths"
import { fileName, fileTabId, START_TAB, tabPath } from "../core/tabs"
import type { definition } from "../definition"
import type { EditorModel } from "../ui/model"
import { PanelView } from "../ui/panel-view"
import { TabLabel } from "../ui/tab-label"
import { ViewCache } from "../ui/view-cache"
import { Documents } from "./documents"
import { Drafts } from "./drafts"
import { FileAccess, type FileTarget } from "./files"
import { restoreTabs } from "./restore"

/** Every tab of the panel shares one render, so the editor and the tree stay mounted across tabs. */
const GROUP = "editor"

/** What the commands need of the panel. */
export type EditorPanel = {
  /** Shows the editor of the current session: its last file, or the tree while no file is open. */
  open(): void
  /** The document on screen. Reactive. */
  shown(): string | undefined
  save(key: string): void
}

/** The side panel: its tabs, its render, and the documents behind them. */
export function setupPanel(ctx: SetupContext<typeof definition>): EditorPanel {
  const drafts = new Drafts(ctx.stores.drafts, (target) =>
    ctx.toast.show({
      title: ctx.t("drafts.tooLarge", { name: fileName(target.path) }),
      description: ctx.t("drafts.tooLarge.description"),
    }),
  )
  // Drafts waiting for the delay are written when the plugin goes away, so a reload keeps them.
  ctx.signal.addEventListener("abort", () => drafts.flush())
  const documents = new Documents(new FileAccess(ctx), drafts)
  const views = new ViewCache()
  documents.subscribe((key, state) => {
    if (!state) views.delete(key)
  })

  const [shown, setShown] = createSignal<string>()
  const [mobileFiles, setMobileFiles] = createSignal<Readonly<Record<string, string>>>({})
  /** The tab last selected in each session, which the **Edit file** command shows again. */
  const focused = new Map<string, string>()

  const panelKey = (id: string) => `${ctx.id}:${id}`

  const locate = (session: SessionRef, path: string): FileTarget | undefined => {
    const root = session.location?.directory
    return root === undefined ? undefined : documents.locate(session.server.id, root, path)
  }

  const target = (session: MountedSession, id: string) => {
    const path = tabPath(id)
    return path === undefined ? undefined : documents.locate(session.server.id, session.directory, path)
  }

  const setMobileFile = (session: SessionRef, path: string | undefined) =>
    setMobileFiles((files) => {
      const { [session.key]: _, ...rest } = files
      return path === undefined ? rest : { ...rest, [session.key]: path }
    })

  const confirmRevert = (target: FileTarget) =>
    ctx.dialogs.confirm({
      title: ctx.t("revert.title"),
      description: ctx.t("revert.description", { name: fileName(target.path) }),
      confirm: ctx.t("revert.confirm"),
      danger: true,
    })

  const model: EditorModel = {
    target,
    state: (key) => documents.state(key),
    open: (target) => documents.open(target),
    pick(session, path) {
      const file = documents.locate(session.server.id, session.directory, path)
      if (!file) {
        ctx.toast.show({ variant: "error", title: ctx.t("error.outside") })
        return
      }
      // The preview tab: the next pick replaces it, the first edit keeps it.
      ctx.layout.open(panelKey(fileTabId(file.path)), session, { tab: "preview" })
    },
    edit(session, target, text, undone) {
      const before = documents.current(target.key)
      const after = documents.edit(target.key, text, undone, session.key)
      // The first edit keeps the preview tab.
      if (before && !isModified(before) && after && isModified(after)) {
        ctx.layout.open(panelKey(fileTabId(target.path)), session)
      }
    },
    save: (key) => void documents.save(key),
    revert: (target) => void documents.revert(target.key, () => confirmRevert(target)),
    openLarge: (key) => documents.openLarge(key),
    retry: (key) => documents.retry(key),
    shown: (key) => setShown(key),
    mobileFile: (session) => mobileFiles()[session.key],
    setMobileFile,
    views,
  }

  const tabs = new Map<string, PanelTab>()

  const fileTab = (id: string, path: string, missing: boolean): PanelTab => {
    const cached = tabs.get(`${missing}:${id}`)
    if (cached) return cached

    const tab: PanelTab = {
      id,
      title: fileName(path),
      label: (state) => {
        const modified = () => {
          const file = target(state.session, id)
          const document = file && documents.state(file.key)
          return !!document && isModified(document)
        }
        return <TabLabel title={fileName(path)} modified={modified()} preview={state.preview} />
      },
      group: GROUP,
      file: path,
      missing,
      fallback: true,
      closable: "compact",
    }
    tabs.set(`${missing}:${id}`, tab)
    return tab
  }

  const startTab: PanelTab = {
    id: START_TAB,
    get title() {
      return ctx.t("start.title")
    },
    label: (state) => <TabLabel title={ctx.t("start.title")} modified={false} preview={state.preview} />,
    group: GROUP,
    transient: true,
    closable: "compact",
  }

  ctx.add(Panel, {
    id: "main",
    region: "side",
    mobile: {
      get title() {
        return ctx.t("panel.title")
      },
      order: 30,
      kind: "menu",
      icon: "pencil-line",
      // Keeps the editor's state while another view shows.
      cached: true,
    },
    normalize(input) {
      const path = tabPath(input.id)
      const relative = path === undefined ? undefined : workspacePath(input.session.directory, path)
      return relative === undefined ? input.id : fileTabId(relative)
    },
    list(input) {
      return input.open.flatMap((id) => {
        if (id === START_TAB) return [startTab]
        // A path outside the workspace is never listed, so never read.
        const file = target(input.session, id)
        if (!file) return []
        return [fileTab(id, file.path, documents.state(file.key)?.status === "missing")]
      })
    },
    render: (props) => (
      <PanelView tab={() => props.tab} session={() => props.session} screen={props.screen} model={model} />
    ),
    focus(input) {
      focused.set(input.session.key, input.tab.id)
    },
    enter() {
      views.focus()
    },
    close(input) {
      const closed = target(input.session, input.tab.id)
      if (focused.get(input.session.key) === input.tab.id) focused.delete(input.session.key)
      if (!closed) return
      if (model.mobileFile(input.session) === closed.path) setMobileFile(input.session, undefined)

      // Another tab, in any session, may still show the document.
      const elsewhere = ctx.sessions.list().some((session) =>
        ctx.layout.stored(session).some((id) => {
          const path = tabPath(id)
          return path !== undefined && locate(session, path)?.key === closed.key
        }),
      )
      if (!elsewhere) documents.release(closed.key)
    },
  })

  restoreTabs(ctx, drafts.stored(), (session, path) => {
    const file = locate(session, path)
    if (!file) return
    const open = ctx.layout.stored(session).some((id) => {
      const shown = tabPath(id)
      return shown !== undefined && locate(session, shown)?.key === file.key
    })
    if (!open) ctx.layout.open(panelKey(fileTabId(file.path)), session, { tab: "append" })
    // Read now, so the tab shows the draft's mark before it is selected.
    documents.open(file)
  })

  return {
    open() {
      const session = ctx.sessions.current()
      if (!session) return
      const stored = ctx.layout.stored(session)
      const last = focused.get(session.key)
      const file = last !== undefined && stored.includes(last) ? last : stored.find((id) => tabPath(id) !== undefined)
      // Without a file, the start tab shows the tree; the first file picked takes its place.
      ctx.layout.open(panelKey(file ?? START_TAB), session, { tab: file ? "open" : "preview" })
    },
    shown,
    save: (key) => void documents.save(key),
  }
}
