# Development

## Architecture

The Rust backend owns filesystem operations, language detection, executable discovery,
installation recipes, process management, PTYs, Git, file-open delivery, launcher lifecycle, project templates, signed updates and local Discord RPC.
React/TypeScript owns the interface and the Monaco/xterm adapters. LSP and DAP messages
travel over native process bridges with Content-Length framing.

| Source | Responsibility |
| --- | --- |
| `src/store.ts`, `src/actions.ts`, `src/commands.ts` | Application state, actions and command bindings |
| `src/components/` | Editor, explorer, terminal and settings; related small views share modules |
| `src/editor/` | Models, extra grammars, editor access and pointer-based tab reordering |
| `src/lsp/`, `src/debug/`, `src/services/` | Protocol integration and frontend task coordination |
| `src-tauri/src/config.rs` | TOML configuration, reloads and native storage |
| `src-tauri/src/fs_ops.rs` | File operations, watching, search and replacements |
| `src-tauri/src/languages.rs` | Catalog loading and native language detection |
| `src-tauri/src/tool_discovery.rs` | Server discovery, executable resolution and installation |
| `src-tauri/src/open_paths.rs` | Queued file-open requests and argument parsing |
| `src-tauri/src/pty.rs`, `process.rs`, `lsp.rs` | Terminal, task and protocol processes |
| `src-tauri/src/git_native.rs` | Git/GitHub integration |
| `src-tauri/src/discord.rs` | Local Discord IPC, discovery, acknowledgments and reconnecting |
| `src/launcher/`, `src/components/ProjectForm.tsx` | Launcher UI and shared project creation form |
| `src-tauri/src/lifecycle.rs` | Process handoff, ready handshake and live project session locks |
| `src-tauri/src/launcher_projects.rs`, `project_templates.rs`, `config.rs` | Project history, metadata, creation, clone and atomic native storage |
| `src-tauri/src/updates.rs` | GitHub channels, verified updater and release manifest generation |

`git_native.rs` is registered as the Rust module `git` through a path attribute.
`src/main.tsx` chooses the frontend from the native startup context. The Monaco workers
imported by the lazy `src/ideEntry.tsx` are required by the editor and are never loaded
by the launcher. Shared theme variables live in `src/config.ts`. The Vim
declaration file provides types for the `monaco-vim` dependency.

## Build and checks

Use root `Build.bat` for Windows or `bash Build.sh` on Linux. No separate helper-script
directory is required. npm lifecycle commands remain in `package.json` for development
and Tauri's frontend build hook.

The build entry points locate the project from their own path and check npm dependencies
before compiling. They use the native target, cache Rust artifacts in `src-tauri/target`
and collect distributable packages in `Build`. Frontend intermediates are written to
`dist`. `src-tauri/build.rs` also rebuilds stale/missing frontend assets when Cargo is
invoked directly; keep this build hook.

```powershell
npm ci
npm run typecheck
npm run build
cargo test --manifest-path src-tauri/Cargo.toml --lib
cargo test --manifest-path src-tauri/Cargo.toml --release --lib
```

For a release executable without an installer:

```powershell
npm run tauri -- build --no-bundle
```

TypeScript checks reject unused local variables, imports and parameters. Native tests
cover configuration compatibility, language catalogs/detection, executable selection,
launch paths, Unicode replacements and undo restoration. Before a release, also exercise
desktop tab dragging, explorer operations, terminal input/resizing, file associations,
LSP startup and package installation on the intended operating system.

## Configuration

The application creates `zenide.config.toml` in its Tauri application configuration
directory. Settings can open that file; saved changes are watched and reloaded. Editor,
terminal, theme, explorer, build/debug settings and keybindings are stored there.
Project history and update preferences are native JSON files beside the existing TOML
configuration in `com.zenide.ide`. Only the launcher registers single-instance handling; both modes retain the original
application identifier, settings directory and webview storage identity. Legacy recent
paths are imported once from the original localStorage history. Telemetry is absent. Discord Rich Presence is automatic for project windows and has
no application settings toggle; Discord account activity-sharing controls remain external.

Custom stdio language-server example:

```toml
[lsp.servers.java]
command = "C:\\Tools\\jdtls.cmd"
args = ["-data", "C:\\My Project\\.jdtls"]
```

Arguments are arrays so paths with spaces remain intact. Legacy Rust/clangd/Python
configuration remains supported. File language detection and installed-server discovery
run automatically; server settings retain explicit paths, scan/restart and installation
controls for troubleshooting or SDK-specific launch requirements.

## Catalogs and assets

Both the frontend and backend use root `languages.json` and `servers.json`; keep them
with the source. Exact filenames, extensions and shebangs participate in detection.
Profiles without a Monaco grammar receive a lexical fallback, not a full language parser.

Discovery checks managed tools, project tools/virtual environments, PATH and common
toolchain locations. Found executables are cached for 30 seconds and misses for 3 seconds;
manual scans clear the cache. A detected executable is not necessarily a ready server.
Use Settings and Output to investigate initialization or installation failures.

The frontend logo is imported from `src/assets/icon.png`. The icon files listed in
`src-tauri/tauri.conf.json` are packaging/runtime inputs and must remain in source control.
The `src-tauri/gen` schemas are generated by Tauri and are not source inputs.

## Generated files

Both lockfiles are required for reproducible dependency installation. Local application
settings, package-manager credentials and environment values do not belong in the
repository. `.gitignore` excludes generated dependencies, builds, caches and local reports.
`.gitattributes` keeps shell scripts on LF and Windows batch files on CRLF.

`node_modules`, `dist`, `src-tauri/target`, `src-tauri/gen` and generated packages can be
removed when no build/application process is using them. The next build regenerates them;
installing dependencies and downloading missing bundling tools requires network access.

## Launcher lifecycle and release validation

One binary has launcher and IDE modes. No arguments select the launcher; directory/file
arguments select the IDE, and `--launcher` explicitly returns to the launcher. Only the
launcher registers single-instance handling. Project processes are tracked with OS file
locks; stale files are cleaned during session scans. Closing the last project starts the
launcher and waits for readiness before exiting. Multiple simultaneous launcher requests
are forwarded to the first instance, including readiness replies.

A handoff uses an ephemeral loopback listener and a random token. The child acknowledges
the requested canonical project only after config, workspace, event services and the UI
have initialized. Failure/timeout keeps the launcher and terminates only the child started
by that handoff. Background pools perform project filesystem operations; Monaco, xterm
and editor services are absent from the launcher entry graph.

The native `--write-update-manifest <signed-artifact> <tag|auto> <channel>` mode produces
release metadata without creating a Tauri window. Setup scripts invoke this only after
Tauri generates a signed package. Never place the private signing key in the project.

Native regression tests cover templates, local Git clone/cancellation, recent history,
pins, invalid paths, corrupt-history recovery, direct opening, session tracking and
positive/negative/mismatched initialization acknowledgments. Before claiming a release
validated, run TypeScript/Vite, native Debug and Release tests, Windows packaging, Linux
AppImage packaging, and actual desktop launcher→IDE→launcher handoffs. Also exercise
unsaved-file cancellation, multiple project windows, installed file associations,
terminal/LSP/Git behavior and a signed update against a real published test release.
A source review or passing unit tests alone does not validate those desktop/distribution
scenarios.

Discord RPC is an in-process Rust worker, active only in project processes. The
frontend sends a debounced file/language/debugging snapshot; the backend reduces
paths to basenames, limits payload text and coalesces updates at 15-second intervals.
Windows uses nonblocking named pipes; Unix uses local nonblocking sockets. The worker
requires READY and SET_ACTIVITY acknowledgments, answers protocol pings and drops bad
or oversized frames. Backoff is bounded at 30 seconds, and a condition variable wakes
shutdown promptly. No Discord token, remote API or extra daemon is used. Native tests
exercise a temporary IPC server, handshake, acknowledged activity, ping/pong, disconnect
and new connections without publishing to a real Discord account.

For packaged Windows CI runners with an unusually long TEMP path, set
`ZENIDE_TEST_ROOT` to a short writable directory before running native tests, for
example `$env:ZENIDE_TEST_ROOT = "$PWD/Build/native-tests"`. This affects only test
fixtures. Operation-owned staging names are bounded, and their cleanup clears Windows
read-only Git-object attributes without allowing deletion of ordinary project folders.

Debug builds also accept `ZENIDE_DEV_PROFILE` to isolate configuration, session locks
and WebView data during desktop smoke tests. Release builds ignore this variable and
continue to use the existing user profile. This lets restricted test environments
validate initialization without writing to the real AppData profile.

## Compact source layout

Small related interface views share `IdeChrome.tsx`, `EditorViews.tsx` and
`PanelViews.tsx`. Variable inspection lives in `DebugPanel.tsx`; shared window controls
and the error boundary remain independent of IDE state so the launcher stays light.
The IDE-only project dialog lives in `App.tsx`, while the reusable form remains separate.

Native detection, discovery, path parsing, storage, filesystem watching/replacement and
DAP helpers are inline modules in their respective domain files. `lib.rs` re-exports
the original crate module names so native commands and callers retain their existing
paths. The source checkout stays below 100 files for browser uploads; generated
node_modules, dist, target, gen and Build contents must be excluded or cleaned first.
