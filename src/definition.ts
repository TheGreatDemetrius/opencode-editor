import { Plugin, Store } from "@opencode/plugin/gui"
import { Schema } from "effect"
import { EMPTY_DRAFTS } from "./core/drafts"
import { en } from "./strings"

/** The app's `pencil-line` with its pencil filled: the tab of a file with unsaved changes. */
const pencilFilled =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="none">' +
  '<path d="M9.58301 17.9166H17.9163" stroke="currentColor" stroke-linecap="square"/>' +
  '<path d="M17.9163 5.83325L14.1663 2.08325L2.08301 14.1666V17.9166H5.83301L17.9163 5.83325Z" fill="currentColor" stroke="currentColor" stroke-linecap="square"/>' +
  "</svg>"

/** Drafts kept between restarts. Entries are checked when read (`readDrafts`), so a bad one does not drop the rest. */
const Drafts = Schema.Struct({ version: Schema.Number, drafts: Schema.Record(Schema.String, Schema.Unknown) })

export const definition = Plugin.define({
  i18n: { en },
  icons: { pencilFilled },
  stores: { drafts: Store.global(Drafts, EMPTY_DRAFTS) },
})
