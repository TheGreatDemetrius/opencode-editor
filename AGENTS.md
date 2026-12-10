# AGENTS.md

## Project overview

`opencode-editor` is a public plugin for OpenCode Desktop: a CodeMirror 6 editor for quick edits to
workspace files while working with an agent.

The full specification, including acceptance criteria, is in [docs/SPEC.md](docs/SPEC.md).
Read it before changing behavior. The order of work and its status are in [docs/PLAN.md](docs/PLAN.md); keep it up to date.

- Write the plugin from scratch; treat `opencode-editor-plugin` only as a reference, not as code to copy.
- UI components are Solid. The GUI API (`@opencode/plugin/gui`) is experimental; target server version is 2.5.x.
- The plugin builds into a single file with no lazy loading.
- UI text is English only, and all strings live in one catalog.

## Related repositories

| Repository | Local path | Used for |
| --- | --- | --- |
| [anomalyco/opencode](https://github.com/anomalyco/opencode) (branch `dev`) | `../opencode` | The host app and its plugin GUI API |
| [TheGreatDemetrius/opencode-editor-plugin](https://github.com/TheGreatDemetrius/opencode-editor-plugin) | `../opencode-editor-plugin` | The earlier trial version |
| [notepad-plus-plus/notepad-plus-plus](https://github.com/notepad-plus-plus/notepad-plus-plus) | `../notepad-plus-plus` | Behavior of unsaved changes and line endings |

## Architecture

Three layers; dependencies point downward only.

1. UI: Solid components (tree, editor, toolbar). They hold no document state.
2. App adapter: the only place that uses the OpenCode API (tabs, commands, dialogs, files, storage).
3. Core: pure modules with no Solid components or app API (documents and drafts, saving and conflicts,
   paths and line endings).

Source layout: `src/gui.tsx` (bundle entry), `src/definition.ts`, `src/strings.ts` (the string catalog),
`src/app/` (adapter), `src/core/` (pure modules). UI components go in `src/ui/`, CodeMirror extensions in
`src/codemirror/`.

- Document state lives in a single document store, as explicit states rather than independent flags.
- CodeMirror extensions are collected in a separate module.
- No module takes on everything at once.
- The storage format carries a version number.

## Testing instructions

- Cover the core with `bun test`.
- Type checking, tests and the build must pass in CI.
- Requires Bun 1.4+. Commands: `bun install`, `bun run typecheck`, `bun test`, `bun run build` (writes
  `dist/gui-experimental.cjs`), `bun run dev` (watch). `bun run check` runs typecheck, tests and build.
- Tests sit next to their module as `*.test.ts`; byte-exact sample files are in `test/fixtures/`.
- Manual release testing is on Windows only.

## Security considerations

- `/api/experimental/fs/write` is not restricted to the workspace and bypasses agent permissions, so the
  plugin must check paths itself. A path outside the workspace must be neither read nor written.
- Symbolic links are not resolved by the API.
- Writes have no ETag condition, so conflict detection is not atomic.
