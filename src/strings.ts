/** Every user-facing string of the plugin. */
export const en = {
  "command.category": "Editor",
  "command.open": "Edit file",
  "command.save": "Save file",

  "panel.title": "Editor",
  "start.title": "Edit file",
  "start.hint": "Select a file to edit",

  "files.show": "Show files",
  "files.hide": "Hide files",
  "files.resize": "Resize files",
  "files.unavailable": "The file tree is not available.",
  "files.back": "Back to the file",
  "files.filter": "Filter files",
  "files.filter.clear": "Clear filter",
  "files.search.loading": "Searching…",
  "files.search.failed": "Couldn't search files",
  "files.search.timeout": "The server took too long to answer",
  "files.search.offline": "Can't reach this server",
  "files.search.empty": "No matching files",

  "toolbar.save": "Save",
  "toolbar.revert": "Revert",
  "toolbar.modified": "Unsaved changes",
  "toolbar.deleted": "Deleted",
  "toolbar.readonly": "Read-only",

  "link.openFile": "Open file…",

  "editor.label": "Text of {{path}}",

  "state.large": "This file is over {{size}}. Large files may be slow to edit.",
  "state.large.open": "Open anyway",
  "state.binary": "This file is binary and can't be edited.",
  "state.utf16": "This file is UTF-16. Only UTF-8 files can be edited.",
  "state.invalidUtf8": "This file is not valid UTF-8. It can't be edited.",
  "state.notFound": "Couldn't find this file",
  "state.failed": "Couldn't open this file: {{message}}",
  "state.saveFailed": "Couldn't save this file: {{message}}",
  "state.retry": "Retry",

  "drafts.tooLarge": "Unsaved changes to {{name}} won't be kept after a restart",
  "drafts.tooLarge.description": "They are too large to store. Save the file to keep them.",

  "revert.title": "Revert unsaved changes?",
  "revert.description": "Your changes to {{name}} will be lost.",
  "revert.confirm": "Revert",
  "revert.failed": "Couldn't revert {{name}}",

  "conflict.title": "The file on disk is newer than your changes.",
  "conflict.description": "Overwrite {{name}} with your changes, or revert to the file on disk and lose them.",
  "conflict.overwrite": "Overwrite",

  "error.outside": "This file is outside the workspace.",
  "error.server": "The server is unavailable.",
  "error.unknown": "Unknown error",
}
