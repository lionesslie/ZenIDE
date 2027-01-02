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
- A filesystem explorer with automatic refresh, active-file reveal,
  keyboard navigation, file operations, undo and Git/diagnostic markers.
- Independent PTY terminal sessions, shell discovery, resizing, output search,
  bracketed paste and visible cursors.
- Git integration, build/run tasks and DAP debugging for supported toolchains.
- Native project launcher with project creation, Git clone, searchable history and pinned projects.
- Opening project folders or files directly from the operating system in an IDE process.
- Configurable themes and live TOML configuration.
- Signed GitHub Release updates with manual checks and available stable/beta/nightly channels.
- Automatic Discord Rich Presence while a project is open; no telemetry.

## Projects

Starting ZenIDE without arguments opens the launcher. Create a project, open an existing
folder or clone a Git repository. Recent and pinned projects persist across sessions;
removing a recent entry never deletes project files. Existing projects in common project
and Documents directories are discovered with bounded background scans.

Templates include Empty, Rust, C, C++, C#, Python, Java, JavaScript, TypeScript, Go,
Kotlin and source workspaces for the remaining language catalog. Tools are detected
natively; missing dependencies have installation instructions and do not block editing.

The launcher starts a separate IDE process, validates its project-ready acknowledgment,
then exits. Failed initialization keeps the launcher open with an error. File → New
Project and Open Project open another IDE process. File → Close Project (and the window
close button) offers Save/Discard/Cancel for modified files. Closing the last project
returns to the launcher; no tray or persistent launcher service is used.

Direct launch skips the launcher:

```powershell
.\Build\ZenIDE.exe "C:\Projects\My Project"
.\Build\ZenIDE.exe "C:\Projects\My Project\src\main.rs"
```

On Linux pass the directory or file to the AppImage in the same way.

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
.\Build.bat
```

```bash
# Linux
bash ./Build.sh
```

The scripts check prerequisites and project dependencies, run the TypeScript check,
build the release application and package it with Tauri.

| Entry point | Output in `Build/` |
| --- | --- |
| `Build.bat` | `ZenIDE.exe` and a versioned NSIS `*-setup.exe` |
| `Build.sh` | A versioned, executable `*.AppImage` |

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

Related source modules are consolidated to keep a clean source checkout below 100 files
for GitHub browser uploads. Generated dependencies and build outputs are not part of
the upload; keep both lockfiles and all referenced icons.


| Path | Purpose |
| --- | --- |
| `src/` | Interface, editor integration and frontend services |
| `src-tauri/src/` | Native services, process bridges and unit tests |
| `src-tauri/icons/` | Icons referenced by the Tauri configuration |
| `languages.json`, `servers.json` | Shared language and server catalogs |
| `Build.bat`, `Build.sh` | The two standalone build entry points |

Keep both lockfiles in source control. `node_modules`, `dist`, `src-tauri/target`,
`src-tauri/gen` and generated `Build` contents are reproducible and ignored by Git.
The build scripts create `Build` automatically; packages are generated locally.
Publish executables, installers, update signatures and manifests through GitHub
Releases. A source checkout contains no ready-made executable; `Build.bat` or
`Build.sh` restores missing dependencies and recreates its platform's packages.

## Publishing signed updates

Updates use https://github.com/lionesslie/ZenIDE/releases. Keep the private signing key
outside the repository and back it up securely; `src-tauri/updater.pub` contains only
the public verification key. The two setup scripts also build unsigned local packages
when no signing key is provided. Only signed release packages can be installed by the updater.

For release builds set `ZENIDE_SIGNING_KEY` (or `TAURI_SIGNING_PRIVATE_KEY`) to the
external key file path and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` if needed. Set
`ZENIDE_UPDATE_CHANNEL` to `stable`, `beta` or `nightly`, and optionally
`ZENIDE_RELEASE_TAG` to the GitHub tag (default: `v` plus the application version).
Keep the version in package.json, Cargo.toml and tauri.conf.json aligned before building.

Upload the versioned installer/AppImage, its `.sig`, and the generated
`<channel>-<os>-<arch>.json` from `Build` to that release. Beta releases must be marked
as prereleases; nightly tags/names must contain `nightly`. The updater shows only channels
that have releases and verifies signatures before installation. Close all project windows
before installing. Failed downloads or signature checks leave the installed application
unchanged. A Linux standalone executable cannot self-update; use the distributed AppImage.

## Discord Rich Presence

Project windows connect automatically to the local Discord desktop client using the
ZenIDE application ID `1582775262242934796`. No bot token, account login, settings
switch or helper process is required. The Rust worker discovers IPC endpoints on
Windows and Linux (including common Flatpak and Snap locations), retries when Discord
starts later, and reconnects after Discord restarts. Activity updates are coalesced
and throttled to avoid flooding Discord. The launcher does not keep a presence worker
running after the IDE takes over.

Only the project name, active file basename, language and editing/debugging state are
published; full local paths and source contents are excluded. Discord must be running
and its own activity-sharing settings control whether others see the activity. Browser
Discord cannot provide the desktop IPC endpoint. Help → Discord Presence Status shows
whether Discord acknowledged the activity or why the connection is waiting/failing.
