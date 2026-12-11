import { Command, MenuItem, type Plugin } from "@opencode/plugin/gui"
import type { definition } from "../definition"
import { setupLinks } from "./links"
import { setupPanel } from "./panel"

export const setup: Plugin.Setup<typeof definition> = (ctx) => {
  const panel = setupPanel(ctx)
  setupLinks(ctx, panel)

  ctx.add(Command, (): Command => ({
    id: "open",
    title: ctx.t("command.open"),
    group: ctx.t("command.category"),
    bind: "mod+alt+e",
    enabled: !!ctx.sessions.current(),
    run: () => panel.open(),
  }))

  ctx.add(Command, (): Command => ({
    id: "save",
    title: ctx.t("command.save"),
    group: ctx.t("command.category"),
    bind: "mod+s",
    // Only while the keyboard focus is in the editor's panel.
    scope: "[data-opencode-editor]",
    editable: true,
    enabled: panel.shown() !== undefined,
    run: () => {
      const key = panel.shown()
      if (key !== undefined) panel.save(key)
    },
  }))

  ctx.add(MenuItem, (): MenuItem => ({
    menu: "session.panel",
    id: "open",
    title: ctx.t("command.open"),
    icon: "pencil-line",
    keybind: `${ctx.id}.open`,
    run: () => panel.open(),
  }))
}
