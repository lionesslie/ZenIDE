import type { ZenConfig, EditorConfig, ExplorerConfig, ThemeConfig, UiConfig } from "./types";

// config
export const defaultKeybindings: Record<string, string> = {
  open_folder: "Ctrl+O",
  save: "Ctrl+S",
  save_all: "Ctrl+Shift+S",
  close_tab: "Ctrl+W",
  quick_open: "Ctrl+P",
  search: "Ctrl+Shift+F",
  search_replace: "Ctrl+Shift+H",
  git: "Ctrl+Shift+G",
  problems: "Ctrl+Shift+M",
  toggle_terminal: "Ctrl+`",
  build: "Ctrl+Shift+B",
  run: "Ctrl+F5",
  debug: "F5",
  format: "Shift+Alt+F",
  settings: "Ctrl+,",
  new_project: "Ctrl+Shift+N",
  reload_config: "Ctrl+Alt+R",
  command_palette: "Ctrl+Shift+P",
  go_to_line: "Ctrl+G",
  go_to_symbol: "Ctrl+Shift+O",
  zoom_in: "Ctrl+=",
  zoom_out: "Ctrl+-",
  zoom_reset: "Ctrl+0",
  toggle_sidebar: "Ctrl+B",
  zen_mode: "Ctrl+Alt+Z",
};

export const defaultConfig: ZenConfig = {
  editor: {
    font_family: "JetBrains Mono",
    font_size: 13,
    tab_size: 4,
    vim_mode: false,
    word_wrap: false,
    minimap: true,
    line_numbers: true,
    auto_save: false,
    smooth_scrolling: true,
  },
  theme: {
    name: "ZenIDE Carbon Studio",
    appearance: "dark",
    background: "#101010",
    panel: "#171717",
    surface: "#202020",
    toolbar: "#121212",
    terminal: "#1B1B1B",
    status_bar: "#171717",
    hover: "#292929",
    active_selection: "#352819",
    text_selection: "#F59E3938",
    muted: "#A0A0A0",
    success: "#77C94F",
    warning: "#E9A13C",
    logo_background: "#292015",
    border: "#303030",
    text: "#E2E2E2",
    accent: "#FF9D28",
    editor_background: "#101010",
    syntax: {
      keyword: "#FF754D",
      string: "#91CF58",
      function: "#5FB3F5",
      number: "#EAB95A",
      comment: "#858585",
      variable: "#E2E2E2",
    },
  },
  ui: {
    sidebar_width: 270,
    bottom_panel_height: 240,
    right_panel_width: 300,
    show_right_panel: false,
    animations_enabled: true,
    show_diagnostics: true,
    font_weight: 450,
  },
  terminal: {
    shell: "",
    font_family: "JetBrains Mono",
    font_size: 12,
    scrollback: 5000,
  },
  lsp: {
    servers: {},
    rust_analyzer_path: "",
    rust_analyzer_args: [],
    clangd_path: "",
    clangd_args: [],
    python_lsp: "pylsp",
    pylsp_path: "",
    pyright_path: "",
    python_path: "",
  },
  build: {
    cargo_extra_args: [],
    cmake_extra_args: [],
    python_extra_args: [],
    cmake_build_dir: "build",
  },
  debug: {
    lldb_dap_path: "",
    debugpy_path: "",
    rust_program: "",
    cpp_program: "",
  },
  explorer: {
    font_size: 14,
    exclude: [
      ".git",
      "node_modules",
      "target",
      "build",
      ".venv",
      "venv",
      "__pycache__",
      ".idea",
      ".DS_Store",
    ],
  },
  keybindings: { ...defaultKeybindings },
};

export const keybindingLabels: { action: string; label: string }[] = [
  { action: "open_folder", label: "Open Project" },
  { action: "save", label: "Save" },
  { action: "save_all", label: "Save All" },
  { action: "close_tab", label: "Close Tab" },
  { action: "quick_open", label: "Quick Open File" },
  { action: "search", label: "Search in Project" },
  { action: "search_replace", label: "Replace in Project" },
  { action: "git", label: "Source Control" },
  { action: "problems", label: "Problems Panel" },
  { action: "toggle_terminal", label: "Toggle Terminal" },
  { action: "build", label: "Build" },
  { action: "run", label: "Run" },
  { action: "debug", label: "Debug" },
  { action: "format", label: "Format Document" },
  { action: "settings", label: "Settings" },
  { action: "new_project", label: "New Project" },
  { action: "reload_config", label: "Reload Config" },
  { action: "command_palette", label: "Command Palette" },
  { action: "go_to_line", label: "Go to Line" },
  { action: "go_to_symbol", label: "Go to Symbol" },
  { action: "zoom_in", label: "Zoom In" },
  { action: "zoom_out", label: "Zoom Out" },
  { action: "zoom_reset", label: "Reset Zoom" },
  { action: "toggle_sidebar", label: "Toggle Sidebar" },
  { action: "zen_mode", label: "Zen Mode" },
];

// uiTheme
function parseHex(value: string): [number, number, number] | null {
  const hex = value.trim();
  const short = /^#([0-9a-f]{3})$/i.exec(hex);
  if (short) {
    const [r, g, b] = short[1].split("");
    return [
      parseInt(r + r, 16),
      parseInt(g + g, 16),
      parseInt(b + b, 16),
    ];
  }
  const full = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!full) return null;
  const raw = full[1];
  return [
    parseInt(raw.slice(0, 2), 16),
    parseInt(raw.slice(2, 4), 16),
    parseInt(raw.slice(4, 6), 16),
  ];
}

function withAlpha(value: string, alpha: number): string {
  const rgb = parseHex(value);
  if (!rgb) return value;
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`;
}

export function applyThemeVariables(theme: ThemeConfig): void {
  const root = document.documentElement;
  const surfaceSolid = theme.panel;
  const surface2Solid = theme.surface;
  root.style.setProperty("--bg", theme.background);
  root.style.setProperty("--surface-solid", surfaceSolid);
  root.style.setProperty("--surface-2-solid", surface2Solid);
  root.style.setProperty("--surface", surfaceSolid);
  root.style.setProperty("--surface-2", surface2Solid);
  root.style.setProperty("--toolbar", theme.toolbar);
  root.style.setProperty("--terminal", theme.terminal);
  root.style.setProperty("--status-bar", theme.status_bar);
  root.style.setProperty("--hover", theme.hover);
  root.style.setProperty("--active", theme.active_selection);
  root.style.setProperty("--selection", theme.text_selection);
  root.style.setProperty("--text-dim", theme.muted);
  root.style.setProperty("--muted", theme.muted);
  root.style.setProperty("--success", theme.success);
  root.style.setProperty("--warning", theme.warning);
  root.style.setProperty("--logo-background", theme.logo_background);
  root.style.setProperty("--border", theme.border);
  root.style.setProperty("--border-strong", withAlpha(theme.text, 0.16));
  root.style.setProperty("--text", theme.text);
  root.style.setProperty("--accent", theme.accent);
  root.style.setProperty("--accent-soft", withAlpha(theme.accent, 0.16));
  root.style.setProperty("--accent-strong", theme.text_selection);
  root.style.setProperty("--editor-bg", theme.editor_background);
}

export function applyUiSettings(ui: UiConfig, explorer: ExplorerConfig): void {
  const root = document.documentElement;
  // A slightly heavier UI weight reads better on dark surfaces without
  // looking bold or breaking text smoothing.
  root.style.setProperty("--font-weight", String(Math.max(450, ui.font_weight)));
  root.style.setProperty("--explorer-font-size", `${explorer.font_size}px`);
  root.classList.toggle("no-animations", !ui.animations_enabled);
}

export function applyEditorFont(editor: EditorConfig): void {
  const family = editor.font_family.replace(/"/g, "").trim() || "JetBrains Mono";
  document.documentElement.style.setProperty(
    "--font-code",
    `"${family}", "Cascadia Code", Consolas, "Courier New", monospace`
  );
}
