import { Command, MenuItem, type Plugin } from "@opencode/plugin/gui"
import type { definition } from "../definition"

export const setup: Plugin.Setup<typeof definition> = (ctx) => {
  // Placeholder until the file tree and the editor panel exist.
  const open = () => void ctx.toast.show({ title: ctx.t("open.unavailable") })

  ctx.add(Command, (): Command => ({
    id: "open",
    title: ctx.t("command.open"),
    group: ctx.t("command.category"),
    bind: "mod+alt+e",
    enabled: !!ctx.sessions.current(),
    run: open,
  }))

  ctx.add(MenuItem, (): MenuItem => ({
    menu: "session.panel",
    id: "open",
    title: ctx.t("command.open"),
    icon: "pencil-line",
    keybind: `${ctx.id}.open`,
    run: open,
  }))
}
