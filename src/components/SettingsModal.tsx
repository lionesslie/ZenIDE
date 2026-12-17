import { useEffect, useRef, useState } from "react";
import { defaultConfig, keybindingLabels } from "../config";
import { useStore } from "../store";
import { openConfigFile } from "../actions";
import * as api from "../api";
import type { ZenConfig } from "../types";
import { CloseIcon } from "./Icons";

type Section =
  | "general"
  | "editor"
  | "terminal"
  | "discord"
  | "lsp"
  | "build"
  | "debug"
  | "explorer"
  | "keys";

const sections: { id: Section; label: string }[] = [
  { id: "general", label: "General" },
  { id: "editor", label: "Editor" },
  { id: "terminal", label: "Terminal" },
  { id: "discord", label: "Discord" },
  { id: "lsp", label: "Language Servers" },
  { id: "build", label: "Build" },
  { id: "debug", label: "Debug" },
  { id: "explorer", label: "Explorer" },
  { id: "keys", label: "Keybindings" },
];

function clone(config: ZenConfig): ZenConfig {
  return JSON.parse(JSON.stringify(config)) as ZenConfig;
}

function ArgsField({
  value,
  onChange,
  placeholder,
}: {
  value: string[];
  onChange: (value: string[]) => void;
  placeholder?: string;
}) {
  const joined = value.join(" ");
  const [text, setText] = useState(joined);
  const focused = useRef(false);

  useEffect(() => {
    if (!focused.current) setText(joined);
  }, [joined]);

  return (
    <input
      className="form-input"
      value={text}
      placeholder={placeholder ?? "Space separated"}
      onFocus={() => {
        focused.current = true;
      }}
      onChange={(event) => setText(event.target.value)}
      onBlur={() => {
        focused.current = false;
        onChange(text.split(/\s+/).filter(Boolean));
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          (event.target as HTMLInputElement).blur();
        }
      }}
    />
  );
}

function ColorField({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="color-field">
      <input
        type="color"
        value={/^#[0-9a-fA-F]{6,8}$/.test(value) ? value.slice(0, 7) : "#000000"}
        onChange={(event) => onChange(event.target.value)}
      />
      <input
        className="form-input"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}

export function SettingsModal() {
  const config = useStore((state) => state.config);
  const configPath = useStore((state) => state.configPath);
  const workspace = useStore((state) => state.workspace);
  const [draft, setDraft] = useState<ZenConfig>(() => clone(config));
  const [section, setSection] = useState<Section>("general");
  const [detectedServers, setDetectedServers] = useState<Record<string, string | null>>({});

  const scanServers = async (settings: ZenConfig["lsp"]) => {
    if (!workspace) return;
    const languages = ["rust", "cpp", "python"];
    const found = await Promise.all(languages.map((language) =>
      api.discoverLanguageServer(language, workspace, settings).catch(() => null)
    ));
    setDetectedServers(Object.fromEntries(languages.map((language, index) => [language, found[index]])));
  };

  useEffect(() => {
    if (section === "lsp") void scanServers(draft.lsp);
  }, [section, workspace]);

  useEffect(() => {
    setDraft(clone(config));
  }, [config]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") useStore.getState().setSettingsOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const updateEditor = (patch: Partial<ZenConfig["editor"]>) =>
    setDraft((previous) => ({
      ...previous,
      editor: { ...previous.editor, ...patch },
    }));
  const updateTheme = (patch: Partial<ZenConfig["theme"]>) =>
    setDraft((previous) => ({
      ...previous,
      theme: { ...previous.theme, ...patch },
    }));
  const updateUi = (patch: Partial<ZenConfig["ui"]>) =>
    setDraft((previous) => ({
      ...previous,
      ui: { ...previous.ui, ...patch },
    }));
  const updateTerminal = (patch: Partial<ZenConfig["terminal"]>) =>
    setDraft((previous) => ({
      ...previous,
      terminal: { ...previous.terminal, ...patch },
    }));
  const updateDiscord = (patch: Partial<ZenConfig["discord"]>) =>
    setDraft((previous) => ({
      ...previous,
      discord: { ...previous.discord, ...patch },
    }));
  const updateLsp = (patch: Partial<ZenConfig["lsp"]>) =>
    setDraft((previous) => ({
      ...previous,
      lsp: { ...previous.lsp, ...patch },
    }));
  const updateBuild = (patch: Partial<ZenConfig["build"]>) =>
    setDraft((previous) => ({
      ...previous,
      build: { ...previous.build, ...patch },
    }));
  const updateDebug = (patch: Partial<ZenConfig["debug"]>) =>
    setDraft((previous) => ({
      ...previous,
      debug: { ...previous.debug, ...patch },
    }));
  const updateExplorer = (patch: Partial<ZenConfig["explorer"]>) =>
    setDraft((previous) => ({
      ...previous,
      explorer: { ...previous.explorer, ...patch },
    }));
  const updateKeybinding = (action: string, value: string) =>
    setDraft((previous) => ({
      ...previous,
      keybindings: { ...previous.keybindings, [action]: value },
    }));

  const save = async () => {
    await useStore.getState().updateConfig(draft);
    useStore.getState().setSettingsOpen(false);
    useStore.getState().toast("Settings saved.", "success");
  };

  return (
    <div
      className="overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          useStore.getState().setSettingsOpen(false);
        }
      }}
    >
      <div className="settings-modal">
        <div className="settings-header">
          <h2>Settings</h2>
          <span className="settings-path" title={configPath}>
            {configPath}
          </span>
          <button
            className="icon-button small"
            title="Close"
            onClick={() => useStore.getState().setSettingsOpen(false)}
          >
            <CloseIcon size={14} />
          </button>
        </div>
        <div className="settings-layout">
          <div className="settings-tabs">
            {sections.map((item) => (
              <button
                key={item.id}
                className={`settings-tab ${
                  section === item.id ? "active" : ""
                }`}
                onClick={() => setSection(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div className="settings-body">
            {section === "general" && (
              <>
                <div className="settings-section">
                  <h3>Theme</h3>
                  <div className="settings-row">
                    <label className="settings-label">Background</label>
                    <ColorField
                      value={draft.theme.background}
                      onChange={(value) => updateTheme({ background: value })}
                    />
                  </div>
                  <div className="settings-row">
                    <label className="settings-label">Panel</label>
                    <ColorField
                      value={draft.theme.panel}
                      onChange={(value) => updateTheme({ panel: value })}
                    />
                  </div>
                  <div className="settings-row">
                    <label className="settings-label">Border</label>
                    <ColorField
                      value={draft.theme.border}
                      onChange={(value) => updateTheme({ border: value })}
                    />
                  </div>
                  <div className="settings-row">
                    <label className="settings-label">Text</label>
                    <ColorField
                      value={draft.theme.text}
                      onChange={(value) => updateTheme({ text: value })}
                    />
                  </div>
                  <div className="settings-row">
                    <label className="settings-label">Accent</label>
                    <ColorField
                      value={draft.theme.accent}
                      onChange={(value) => updateTheme({ accent: value })}
                    />
                  </div>
                  <div className="settings-row">
                    <label className="settings-label">Editor background</label>
                    <ColorField
                      value={draft.theme.editor_background}
                      onChange={(value) =>
                        updateTheme({ editor_background: value })
                      }
                    />
                  </div>
                  {([
                    ["surface", "Surface"], ["toolbar", "Toolbar"], ["terminal", "Terminal background"],
                    ["status_bar", "Status bar"], ["hover", "Hover"], ["active_selection", "Active selection"],
                    ["text_selection", "Text selection"], ["muted", "Muted text"], ["success", "Success"],
                    ["warning", "Warning"], ["logo_background", "Logo background"],
                  ] as const).map(([key, label]) => <div className="settings-row" key={key}>
                    <label className="settings-label">{label}</label>
                    <ColorField value={draft.theme[key]} onChange={(value) => updateTheme({ [key]: value })} />
                  </div>)}
                </div>
                <div className="settings-section">
                  <h3>Syntax colors</h3>
                  {(["keyword", "string", "function", "number", "comment", "variable"] as const).map((key) =>
                    <div className="settings-row" key={key}><label className="settings-label">{key}</label>
                      <ColorField value={draft.theme.syntax[key]} onChange={(value) => updateTheme({ syntax: { ...draft.theme.syntax, [key]: value } })} />
                    </div>)}
                </div>
                <div className="settings-section">
                  <h3>Diagnostics</h3>
                  <label className="checkbox-label"><input type="checkbox" checked={draft.ui.show_diagnostics}
                    onChange={(event) => updateUi({ show_diagnostics: event.target.checked })} />Show errors and warnings</label>
                </div>
                <div className="settings-section">
                  <h3>Layout</h3>
                  <div className="settings-row">
                    <label className="settings-label">Sidebar width</label>
                    <input
                      className="form-input number"
                      type="number"
                      min={180}
                      max={500}
                      value={draft.ui.sidebar_width}
                      onChange={(event) =>
                        updateUi({ sidebar_width: Number(event.target.value) })
                      }
                    />
                  </div>
                  <div className="settings-row">
                    <label className="settings-label">Bottom panel height</label>
                    <input
                      className="form-input number"
                      type="number"
                      min={120}
                      max={800}
                      value={draft.ui.bottom_panel_height}
                      onChange={(event) =>
                        updateUi({
                          bottom_panel_height: Number(event.target.value),
                        })
                      }
                    />
                  </div>
                  <div className="settings-row">
                    <label className="settings-label">Right panel width</label>
                    <input
                      className="form-input number"
                      type="number"
                      min={200}
                      max={600}
                      value={draft.ui.right_panel_width}
                      onChange={(event) =>
                        updateUi({ right_panel_width: Number(event.target.value) })
                      }
                    />
                  </div>
                  <div className="settings-row">
                    <label className="settings-label">Font weight</label>
                    <input
                      className="form-input number"
                      type="number"
                      min={300}
                      max={800}
                      step={100}
                      value={draft.ui.font_weight}
                      onChange={(event) =>
                        updateUi({ font_weight: Number(event.target.value) })
                      }
                    />
                  </div>
                  <label className="checkbox-label">
                    <input
                      type="checkbox"
                      checked={draft.ui.animations_enabled}
                      onChange={(event) =>
                        updateUi({ animations_enabled: event.target.checked })
                      }
                    />
                    Interface animations
                  </label>
                  <label className="checkbox-label">
                    <input
                      type="checkbox"
                      checked={draft.ui.show_right_panel}
                      onChange={(event) =>
                        updateUi({ show_right_panel: event.target.checked })
                      }
                    />
                    Open right panel on start
                  </label>
                </div>
              </>
            )}

            {section === "editor" && (
              <div className="settings-section">
                <h3>Editor</h3>
                <div className="settings-row">
                  <label className="settings-label">Font</label>
                  <input
                    className="form-input"
                    value={draft.editor.font_family}
                    onChange={(event) =>
                      updateEditor({ font_family: event.target.value })
                    }
                  />
                </div>
                <div className="settings-row">
                    <label className="settings-label">Font size</label>
                  <input
                    className="form-input number"
                    type="number"
                    min={9}
                    max={32}
                    value={draft.editor.font_size}
                    onChange={(event) =>
                      updateEditor({ font_size: Number(event.target.value) })
                    }
                  />
                </div>
                <div className="settings-row">
                    <label className="settings-label">Tab size</label>
                  <input
                    className="form-input number"
                    type="number"
                    min={1}
                    max={12}
                    value={draft.editor.tab_size}
                    onChange={(event) =>
                      updateEditor({ tab_size: Number(event.target.value) })
                    }
                  />
                </div>
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={draft.editor.vim_mode}
                    onChange={(event) =>
                      updateEditor({ vim_mode: event.target.checked })
                    }
                  />
                  Vim modu
                </label>
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={draft.editor.word_wrap}
                    onChange={(event) =>
                      updateEditor({ word_wrap: event.target.checked })
                    }
                  />
                  Word wrap
                </label>
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={draft.editor.minimap}
                    onChange={(event) =>
                      updateEditor({ minimap: event.target.checked })
                    }
                  />
                  Mini harita
                </label>
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={draft.editor.line_numbers}
                    onChange={(event) =>
                      updateEditor({ line_numbers: event.target.checked })
                    }
                  />
                  Line numbers
                </label>
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={draft.editor.smooth_scrolling}
                    onChange={(event) =>
                      updateEditor({ smooth_scrolling: event.target.checked })
                    }
                  />
                    Smooth scrolling
                </label>
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={draft.editor.auto_save}
                    onChange={(event) =>
                      updateEditor({ auto_save: event.target.checked })
                    }
                  />
                  Auto save after 1 second
                </label>
              </div>
            )}

            {section === "terminal" && (
              <div className="settings-section">
                <h3>Terminal</h3>
                <div className="settings-row">
                  <label className="settings-label">Shell</label>
                  <input
                    className="form-input"
                    placeholder="Empty = system default"
                    value={draft.terminal.shell}
                    onChange={(event) =>
                      updateTerminal({ shell: event.target.value })
                    }
                  />
                </div>
                <div className="settings-row">
                  <label className="settings-label">Font</label>
                  <input
                    className="form-input"
                    value={draft.terminal.font_family}
                    onChange={(event) =>
                      updateTerminal({ font_family: event.target.value })
                    }
                  />
                </div>
                <div className="settings-row">
                  <label className="settings-label">Font size</label>
                  <input
                    className="form-input number"
                    type="number"
                    min={9}
                    max={28}
                    value={draft.terminal.font_size}
                    onChange={(event) =>
                      updateTerminal({ font_size: Number(event.target.value) })
                    }
                  />
                </div>
                <div className="settings-row">
                  <label className="settings-label">Scrollback</label>
                  <input
                    className="form-input number"
                    type="number"
                    min={500}
                    max={50000}
                    step={500}
                    value={draft.terminal.scrollback}
                    onChange={(event) =>
                      updateTerminal({ scrollback: Number(event.target.value) })
                    }
                  />
                </div>
                <p className="settings-hint">
                  Applies to new terminals. When saved, open terminals' font is
                  also updated.
                </p>
              </div>
            )}

            {section === "discord" && (
              <div className="settings-section">
                <h3>Discord Rich Presence</h3>
                <p className="settings-hint">Show your ZenIDE activity in the Discord desktop app. Application ID: 1582775262242934796.</p>
                {([
                  ["enabled", "Enable Rich Presence"],
                  ["show_project", "Show project name"],
                  ["show_file", "Show active file name"],
                  ["show_language", "Show programming language"],
                  ["show_elapsed", "Show session time"],
                ] as const).map(([key, label]) => <label className="checkbox-label" key={key}>
                  <input type="checkbox" checked={draft.discord[key]}
                    onChange={(event) => updateDiscord({ [key]: event.target.checked })} />{label}
                </label>)}
                <p className="settings-hint">Only the displayed names and activity are shared. Full file paths and file contents are never sent.</p>
              </div>
            )}

            {section === "lsp" && (
              <div className="settings-section">
                <h3>Language Servers</h3>
                <p className="settings-hint">
                  Installed servers are discovered in the workspace, Python virtual environments, and PATH. Nothing is downloaded automatically.
                </p>
                <button className="small-button" onClick={() => void scanServers(draft.lsp)}>Scan installed servers</button>
                {(["rust", "cpp", "python"] as const).map((language) => (
                  <div className="settings-row" key={language}>
                    <label className="settings-label">{language === "cpp" ? "C++" : language === "rust" ? "Rust" : "Python"}</label>
                    <span className="settings-hint">{detectedServers[language] ?? "No installed server found"}</span>
                  </div>
                ))}
                <div className="settings-row">
                  <label className="settings-label">rust-analyzer path</label>
                  <input
                    className="form-input"
                    placeholder="rust-analyzer"
                    value={draft.lsp.rust_analyzer_path}
                    onChange={(event) =>
                      updateLsp({ rust_analyzer_path: event.target.value })
                    }
                  />
                </div>
                <div className="settings-row">
                  <label className="settings-label">rust-analyzer arguments</label>
                  <ArgsField
                    value={draft.lsp.rust_analyzer_args}
                    onChange={(value) => updateLsp({ rust_analyzer_args: value })}
                  />
                </div>
                <div className="settings-row">
                  <label className="settings-label">clangd path</label>
                  <input
                    className="form-input"
                    placeholder="clangd"
                    value={draft.lsp.clangd_path}
                    onChange={(event) =>
                      updateLsp({ clangd_path: event.target.value })
                    }
                  />
                </div>
                <div className="settings-row">
                  <label className="settings-label">clangd arguments</label>
                  <ArgsField
                    value={draft.lsp.clangd_args}
                    onChange={(value) => updateLsp({ clangd_args: value })}
                  />
                </div>
                <div className="settings-row">
                  <label className="settings-label">Python LSP</label>
                  <select
                    className="form-input"
                    value={draft.lsp.python_lsp}
                    onChange={(event) =>
                      updateLsp({ python_lsp: event.target.value })
                    }
                  >
                    <option value="pylsp">pylsp</option>
                    <option value="pyright">pyright-langserver</option>
                  </select>
                </div>
                <div className="settings-row">
                  <label className="settings-label">pylsp path</label>
                  <input
                    className="form-input"
                    placeholder="pylsp"
                    value={draft.lsp.pylsp_path}
                    onChange={(event) =>
                      updateLsp({ pylsp_path: event.target.value })
                    }
                  />
                </div>
                <div className="settings-row">
                  <label className="settings-label">pyright path</label>
                  <input
                    className="form-input"
                    placeholder="pyright-langserver"
                    value={draft.lsp.pyright_path}
                    onChange={(event) =>
                      updateLsp({ pyright_path: event.target.value })
                    }
                  />
                </div>
                <div className="settings-row">
                  <label className="settings-label">Python interpreter</label>
                  <input
                    className="form-input"
                    placeholder="python"
                    value={draft.lsp.python_path}
                    onChange={(event) =>
                      updateLsp({ python_path: event.target.value })
                    }
                  />
                </div>
              </div>
            )}

            {section === "build" && (
              <div className="settings-section">
                <h3>Build and Run</h3>
                <div className="settings-row">
                  <label className="settings-label">cargo extra arguments</label>
                  <ArgsField
                    value={draft.build.cargo_extra_args}
                    onChange={(value) =>
                      updateBuild({ cargo_extra_args: value })
                    }
                  />
                </div>
                <div className="settings-row">
                  <label className="settings-label">cmake extra arguments</label>
                  <ArgsField
                    value={draft.build.cmake_extra_args}
                    onChange={(value) =>
                      updateBuild({ cmake_extra_args: value })
                    }
                  />
                </div>
                <div className="settings-row">
                  <label className="settings-label">python extra arguments</label>
                  <ArgsField
                    value={draft.build.python_extra_args}
                    onChange={(value) =>
                      updateBuild({ python_extra_args: value })
                    }
                  />
                </div>
                <div className="settings-row">
                  <label className="settings-label">CMake build directory</label>
                  <input
                    className="form-input"
                    value={draft.build.cmake_build_dir}
                    onChange={(event) =>
                      updateBuild({ cmake_build_dir: event.target.value })
                    }
                  />
                </div>
                <p className="settings-hint">
                  In CMake projects clangd uses compile_commands.json from the
                  build directory.
                </p>
              </div>
            )}

            {section === "debug" && (
              <div className="settings-section">
                <h3>Debug</h3>
                <div className="settings-row">
                  <label className="settings-label">lldb-dap path</label>
                  <input
                    className="form-input"
                    placeholder="lldb-dap"
                    value={draft.debug.lldb_dap_path}
                    onChange={(event) =>
                      updateDebug({ lldb_dap_path: event.target.value })
                    }
                  />
                </div>
                <div className="settings-row">
                  <label className="settings-label">debugpy Python path</label>
                  <input
                    className="form-input"
                    placeholder="python (debugpy must be installed)"
                    value={draft.debug.debugpy_path}
                    onChange={(event) =>
                      updateDebug({ debugpy_path: event.target.value })
                    }
                  />
                </div>
                <div className="settings-row">
                  <label className="settings-label">Rust program</label>
                  <input
                    className="form-input"
                    placeholder="target/debug/uygulama"
                    value={draft.debug.rust_program}
                    onChange={(event) =>
                      updateDebug({ rust_program: event.target.value })
                    }
                  />
                </div>
                <div className="settings-row">
                  <label className="settings-label">C++ program</label>
                  <input
                    className="form-input"
                    placeholder="build/bin/uygulama"
                    value={draft.debug.cpp_program}
                    onChange={(event) =>
                      updateDebug({ cpp_program: event.target.value })
                    }
                  />
                </div>
                <p className="settings-hint">
                  lldb-dap for Rust/C++, debugpy for Python. Empty
                  values are resolved via PATH.
                </p>
              </div>
            )}

            {section === "explorer" && (
              <div className="settings-section">
                <h3>Explorer</h3>
                <div className="settings-row">
                  <label className="settings-label">Font boyutu</label>
                  <input
                    className="form-input number"
                    type="number"
                    min={10}
                    max={24}
                    value={draft.explorer.font_size}
                    onChange={(event) =>
                      updateExplorer({ font_size: Number(event.target.value) })
                    }
                  />
                </div>
                <p className="settings-hint">
                  Excluded folder/file names (one per line).
                </p>
                <textarea
                  className="form-input exclude-textarea"
                  rows={10}
                  value={draft.explorer.exclude.join("\n")}
                  onChange={(event) =>
                    updateExplorer({
                      exclude: event.target.value
                        .split("\n")
                        .map((line) => line.trim())
                        .filter(Boolean),
                    })
                  }
                />
              </div>
            )}

            {section === "keys" && (
              <div className="settings-section">
                <h3>Keyboard Shortcuts</h3>
                <p className="settings-hint">
                  Example: Ctrl+S, Ctrl+Shift+P, F5, Shift+Alt+F. Changes
                  take effect when saved.
                </p>
                {keybindingLabels.map((item) => (
                  <div className="settings-row" key={item.action}>
                    <label className="settings-label">{item.label}</label>
                    <input
                      className="form-input"
                      value={draft.keybindings[item.action] ?? ""}
                      onChange={(event) =>
                        updateKeybinding(item.action, event.target.value)
                      }
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
        <div className="settings-footer">
          <div className="settings-actions">
            <button
              className="secondary-button"
              onClick={() => {
                void openConfigFile();
                useStore.getState().setSettingsOpen(false);
              }}
            >
              Open Config File
            </button>
            <button
              className="secondary-button"
              onClick={() => setDraft(clone(defaultConfig))}
            >
              Reset to Defaults
            </button>
          </div>
          <div className="settings-actions">
            <button
              className="secondary-button"
              onClick={() => useStore.getState().setSettingsOpen(false)}
            >
              Cancel
            </button>
            <button className="primary-button" onClick={() => void save()}>
              Save
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
