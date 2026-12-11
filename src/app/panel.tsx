import { Panel, type MountedSession, type PanelTab, type SessionRef, type SetupContext } from "@opencode/plugin/gui"
import { createSignal } from "solid-js"
import { isModified } from "../core/document"
import { workspacePath } from "../core/paths"
import { fileName, fileTabId, START_TAB, tabPath } from "../core/tabs"
import type { definition } from "../definition"
import type { EditorModel } from "../ui/model"
import { ConflictDialog } from "../ui/conflict-dialog"
import { PanelView } from "../ui/panel-view"
import { TabLabel } from "../ui/tab-label"
import { ViewCache } from "../ui/view-cache"
import { Documents, type ConflictChoice } from "./documents"
import { Drafts } from "./drafts"
import { FileAccess, type FileTarget } from "./files"
import { restoreTabs } from "./restore"
import { FileSearch } from "./search"
import { FileWatcher } from "./watch"

/** Every tab of the panel shares one render, so the editor and the tree stay mounted across tabs. */
const GROUP = "editor"

/** A file a link or a command asks the panel to show. */
export type OpenFileRequest = {
  session: SessionRef
  /** The path relative to the workspace. */
  path: string
  /** 1-based. */
  line?: number
  /** 1-based. */
  column?: number
  /** Keeps the narrow layout's view: the agent opened it, not the user. */
  background?: boolean
  /** False keeps the tab, as Enter in the filter does; otherwise it opens in the preview tab. */
  preview?: boolean
}

/** What the commands and links need of the panel. */
export type EditorPanel = {
  /** Shows the tree of the current session, to pick a file; open file tabs stay. */
  open(): void
  /** Opens a workspace file, optionally at a line, in its session. */
  openFile(request: OpenFileRequest): void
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
  const documents = new Documents(new FileAccess(ctx), drafts, (target, message) =>
    ctx.toast.show({
      variant: "error",
      title: ctx.t("revert.failed", { name: fileName(target.path) }),
      description: message,
    }),
  )
  const views = new ViewCache()
  documents.subscribe((key, state) => {
    if (!state) {
      views.delete(key)
      return
    }
    // A request for a document without text must not fire when the text arrives later.
    if (state.status === "error" || (state.status === "readonly" && state.text === null)) views.clearReveal(key)
  })
  // Keeps open documents in step with their files on disk.
  new FileWatcher(ctx, documents)

  const searches = new FileSearch(ctx)
  ctx.signal.addEventListener("abort", () => searches.dispose())

  const [shown, setShown] = createSignal<string>()
  const [mobileFiles, setMobileFiles] = createSignal<Readonly<Record<string, string>>>({})
  /** Sessions whose narrow layout shows the tree over their file. */
  const [mobileTrees, setMobileTrees] = createSignal<ReadonlySet<string>>(new Set())

  const panelKey = (id: string) => `${ctx.id}:${id}`

  const locate = (session: SessionRef, path: string): FileTarget | undefined => {
    const root = session.location?.directory
    return root === undefined ? undefined : documents.locate(session.server.id, root, path)
  }

  const target = (session: MountedSession, id: string) => {
    const path = tabPath(id)
    return path === undefined ? undefined : documents.locate(session.server.id, session.directory, path)
  }

  const setMobileTree = (session: SessionRef, open: boolean) =>
    setMobileTrees((sessions) => {
      if (sessions.has(session.key) === open) return sessions
      const next = new Set(sessions)
      if (open) next.add(session.key)
      else next.delete(session.key)
      return next
    })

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

  const askConflict = (target: FileTarget) =>
    new Promise<ConflictChoice>((resolve) => {
      ctx.dialogs.open((dialog) => (
        <ConflictDialog
          name={fileName(target.path)}
          done={(choice) => {
            resolve(choice)
            dialog.close()
          }}
        />
      ))
    })

  const save = (key: string) => void documents.save(key, askConflict)

  const openFile = (request: OpenFileRequest) => {
    const file = locate(request.session, request.path)
    if (!file) {
      ctx.toast.show({ variant: "error", title: ctx.t("error.outside") })
      return
    }

    // Remember the file for the narrow layout even when its session is not mounted: switching to it must show the
    // file, not the tree.
    if (!request.background) {
      setMobileFile(request.session, file.path)
      setMobileTree(request.session, false)
    }

    // The preview tab: the next pick replaces it, the first edit keeps it.
    const preview = request.preview !== false
    ctx.layout.open(panelKey(fileTabId(file.path)), request.session, {
      tab: preview ? "preview" : undefined,
      background: request.background,
    })
    // Read now, so the tab shows a missing file or a draft before it is selected.
    documents.open(file)
    if (request.line !== undefined) {
      views.reveal(file.key, {
        line: request.line,
        column: request.column,
        focus: !request.background,
        tab: request.session.key,
      })
    }
  }

  const model: EditorModel = {
    target,
    state: (key) => documents.state(key),
    open: (target) => documents.open(target),
    pick(session, path, permanent) {
      openFile({ session, path, preview: !permanent })
    },
    edit(session, target, text, undone) {
      const before = documents.current(target.key)
      const after = documents.edit(target.key, text, undone, session.key)
      // The first edit keeps the preview tab.
      if (before && !isModified(before) && after && isModified(after)) {
        ctx.layout.open(panelKey(fileTabId(target.path)), session)
      }
    },
    save,
    revert: (target) => void documents.revert(target.key, () => confirmRevert(target)),
    openLarge: (key) => documents.openLarge(key),
    retry: (key) => documents.retry(key),
    shown: (key) => setShown(key),
    filter: (session) => searches.query(session),
    setFilter: (session, value) => searches.setQuery(session, value),
    filterView: (session) => searches.view(session),
    syncFilter: (session) => searches.sync(session),
    retryFilter: (session) => searches.retry(session),
    mobileFile: (session) => mobileFiles()[session.key],
    setMobileFile,
    mobileTree: (session) => mobileTrees().has(session.key),
    setMobileTree,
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
    enter() {
      views.focus()
    },
    close(input) {
      const closed = target(input.session, input.tab.id)
      if (!closed) return
      // The reveal belongs to the tab that asked for it; a duplicate tab in another session keeps it.
      views.clearReveal(closed.key, input.session.key)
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
      // Always a file to choose: the start tab shows the tree, and the file picked takes its place. Open file tabs
      // stay, the preview tab included; the narrow layout shows the tree over its file.
      if (ctx.layout.narrow()) {
        setMobileTree(session, true)
        ctx.layout.open(panelKey(START_TAB), session, { tab: "preview" })
      } else {
        ctx.layout.open(panelKey(START_TAB), session, { tab: "select" })
      }
    },
    openFile,
    shown,
    save,
  }
}
