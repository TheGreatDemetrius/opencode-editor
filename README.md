# opencode-editor

A plugin for OpenCode Desktop: quick edits to workspace files while working with an agent.

## Install from source

```bash
bun install
bun run build
```

Then list the plugin directory in the global `opencode.json`:

```jsonc
{
  "plugins": ["C:/path/to/opencode-editor"]
}
```

## Usage

Open a session and press `Mod+Alt+E`, or choose **Edit file** from the side panel's `+` menu.

## Limitations

- Requires an OpenCode 2.5.x server. The GUI plugin API is experimental.

## Development

`bun run dev` rebuilds on change; `bun run check` runs the typecheck, tests and build.

## License

Licensed under the [MIT License](LICENSE.txt).
