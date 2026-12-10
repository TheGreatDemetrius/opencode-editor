import { Plugin } from "@opencode/plugin/gui"
import { setup } from "./app/setup"
import { definition } from "./definition"

export default Plugin.define({ ...definition, setup })
