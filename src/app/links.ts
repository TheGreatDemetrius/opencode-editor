import { LinkHandler, type Link, type SetupContext } from "@opencode/plugin/gui"
import { LinkChecks } from "../core/link-checks"
import { routeLink } from "../core/link-route"
import { resolveLinkPath } from "../core/link-path"
import type { definition } from "../definition"
import type { EditorPanel } from "./panel"

/**
 * Wins over the app's own file handler, which links every local path with priority 0. Stays below handlers that claim
 * their own links: browser 5/6, browser element 10 and artifacts 6. Review has 1 too, but `routeLink` leaves its
 * origin to the review plugin.
 */
const PRIORITY = 1

/**
 * Opens workspace files from the agent's messages: inline code and markdown links. Clicking a path opens it in the
 * link's session, in the preview tab, and moves the cursor to the line and column the link names.
 */
export function setupLinks(ctx: SetupContext<typeof definition>, panel: EditorPanel): void {
  const checks = new LinkChecks()
  ctx.signal.addEventListener("abort", () => checks.clear())

  const match = (link: Link): boolean => {
    const session = link.session ?? ctx.sessions.current()
    if (!session) return false
    return routeLink(link) !== undefined
  }

  const exists = (link: Link): boolean | Promise<boolean> => {
    const current = ctx.sessions.current()
    if (!current) return false
    const session = link.session ?? current
    // The screen's files belong to the routed session only.
    if (session.key !== current.key) return false
    const screen = ctx.screen.current()
    if (!screen) return false

    const root = session.location?.directory ?? current.location?.directory
    if (!root) return false
    const target = routeLink(link)
    if (!target) return false
    const path = resolveLinkPath(root, link.base, target.path)
    if (path === undefined) return false

    return checks.check(
      `${session.key}\n${root}\n${path}`,
      () => screen.file.exists(path),
      () => {
        const routed = ctx.sessions.current()
        return (
          routed !== undefined &&
          routed.key === session.key &&
          ctx.screen.current() === screen &&
          routed.location?.directory === root
        )
      },
    )
  }

  const open = (link: Link): void => {
    const current = ctx.sessions.current()
    const session = link.session ?? current
    if (!session) return
    const root =
      session.location?.directory ?? (session.key === current?.key ? current.location?.directory : undefined)
    if (!root) return
    const target = routeLink(link)
    if (!target) return

    const path = resolveLinkPath(root, link.base, target.path)
    if (path === undefined) {
      ctx.toast.show({
        variant: "error",
        title: ctx.t("error.outside"),
        actions: [{ label: ctx.t("link.openFile"), run: () => panel.open() }],
      })
      return
    }

    panel.openFile({
      session,
      path,
      line: target.line,
      column: target.column,
      background: link.background,
    })
  }

  ctx.add(LinkHandler, { priority: PRIORITY, match, exists, open })
}
