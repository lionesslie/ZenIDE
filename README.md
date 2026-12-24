# ZenIDE

A desktop IDE built with a Rust/Tauri backend and a React/TypeScript interface.
Monaco provides the editor and xterm provides the integrated terminal.

## Features

- Editable tabs with drag-to-reorder, session restoration, breadcrumbs, search,
  formatting, Vim mode, autosave and configurable keybindings.
- Automatic language detection for 113 language/file profiles and 230 extensions.
  Syntax highlighting works independently of language servers. Languages without a
  bundled grammar use a basic lexical fallback.
- Native discovery of 52 language-server profiles. Settings includes installation
  recipes for 21 profiles, official installation guides and custom stdio commands.
- A filesystem explorer with automatic refresh, active-file reveal, filtering,
  keyboard navigation, file operations, undo and Git/diagnostic markers.
- Independent PTY terminal sessions, shell discovery, resizing, output search,
  bracketed paste and visible cursors.
- Git integration, build/run tasks and DAP debugging for supported toolchains.
- Opening files from the operating system, including delivery to an existing window.
- Configurable themes and live TOML configuration.
- Automatic Discord Rich Presence showing project/file basenames, language, activity
  and elapsed time. Full paths and file contents are not included.

## Requirements

- Node.js 18+ with npm and a stable Rust toolchain.
- Windows: MSVC and Visual Studio C++ Build Tools; WebView2 to run the application.
- Linux: a C/C++ toolchain, pkg-config, GTK 3 and WebKitGTK 4.1 development packages.
  See the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/).
- Network access when dependencies or Tauri packaging tools need downloading.

Language servers, compilers, debuggers and SDKs are separate tools. Installed executables
are discovered automatically; initialization still depends on their runtime and project
configuration. Native Godot TCP LSP requires a stdio adapter.

## Build

Run the entry point for the current operating system from any working directory:

```powershell
# Windows
.\build.bat
```

```bash
# Linux
bash ./build.sh
```

The scripts check prerequisites and project dependencies, run the TypeScript check,
build the release application and package it with Tauri.

| Entry point | Output in `Build/` |
| --- | --- |
| `build.bat` | `ZenIDE.exe` and a versioned NSIS `*-setup.exe` |
| `build.sh` | A versioned, executable `*.AppImage` |

If setup packaging cannot download NSIS, the Windows release executable is still saved
and the script exits with an error. AppImage packaging requires Linux. An installed
Windows package registers the supported Open With associations; other files can also
be opened by passing their paths to the executable.

## Development

```powershell
npm ci
npm run tauri dev
```

Run the available checks directly:

```powershell
npm run typecheck
npm run build
cargo test --manifest-path src-tauri/Cargo.toml --lib
cargo test --manifest-path src-tauri/Cargo.toml --release --lib
```

For architecture and configuration details, see [DEVELOPMENT.md](DEVELOPMENT.md).

## Shortcuts

| Action | Default binding |
| --- | --- |
| Save / save all | `Ctrl+S` / `Ctrl+Shift+S` |
| Quick open / command palette | `Ctrl+P` / `Ctrl+Shift+P` |
| Project search / replace | `Ctrl+Shift+F` / `Ctrl+Shift+H` |
| Terminal | ``Ctrl+` `` |
| Build / run / debug | `Ctrl+Shift+B` / `Ctrl+F5` / `F5` |
| Format | `Shift+Alt+F` |
| Settings | `Ctrl+,` |

## Repository contents

| Path | Purpose |
| --- | --- |
| `src/` | Interface, editor integration and frontend services |
| `src-tauri/src/` | Native services, process bridges and unit tests |
| `src-tauri/icons/` | Icons referenced by the Tauri configuration |
| `languages.json`, `servers.json` | Shared language and server catalogs |
| `build.bat`, `build.sh` | The two standalone build entry points |

Keep both lockfiles in source control. `node_modules`, `dist`, `src-tauri/target`,
`src-tauri/gen` and generated `Build` contents are reproducible and ignored by Git.
Only `.gitkeep` is retained in `Build`; packages are generated locally.
