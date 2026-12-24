import * as monaco from "monaco-editor";
import type {
  EditorConfig,
  ExplorerConfig,
  ThemeConfig,
  UiConfig,
} from "./types";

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

export function applyTheme(theme: ThemeConfig): void {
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
  defineMonacoTheme(theme);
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

export function defineMonacoTheme(theme: ThemeConfig): void {
  monaco.editor.defineTheme("zen-dark", {
    base: "vs-dark",
    inherit: true,
    rules: [
      // CLion / JetBrains Darcula-inspired token palette.
      // Comments.
      { token: "comment", foreground: theme.syntax.comment.slice(1), fontStyle: "italic" },
      { token: "comment.doc", foreground: theme.syntax.comment.slice(1), fontStyle: "italic" },

      // Keywords and preprocessor directives.
      { token: "keyword", foreground: theme.syntax.keyword.slice(1) },
      { token: "keyword.control", foreground: theme.syntax.keyword.slice(1) },
      { token: "keyword.operator", foreground: theme.syntax.variable.slice(1) },
      { token: "keyword.type", foreground: theme.syntax.keyword.slice(1) },
      { token: "keyword.directive", foreground: theme.syntax.keyword.slice(1) },
      { token: "keyword.directive.include", foreground: theme.syntax.keyword.slice(1) },
      { token: "keyword.directive.include.begin", foreground: theme.syntax.keyword.slice(1) },
      { token: "keyword.directive.include.end", foreground: theme.syntax.keyword.slice(1) },

      // Strings, numbers, regexes and escapes.
      { token: "string", foreground: theme.syntax.string.slice(1) },
      { token: "string.quote", foreground: theme.syntax.string.slice(1) },
      { token: "string.escape", foreground: theme.syntax.string.slice(1) },
      { token: "string.escape.invalid", foreground: theme.syntax.string.slice(1), fontStyle: "underline" },
      { token: "string.invalid", foreground: theme.syntax.string.slice(1), fontStyle: "underline" },
      { token: "string.include.identifier", foreground: theme.syntax.string.slice(1) },
      { token: "string.raw", foreground: theme.syntax.string.slice(1) },
      { token: "string.key.json", foreground: theme.syntax.string.slice(1) },
      { token: "string.value.json", foreground: theme.syntax.string.slice(1) },
      { token: "number", foreground: theme.syntax.number.slice(1) },
      { token: "number.float", foreground: theme.syntax.number.slice(1) },
      { token: "number.hex", foreground: theme.syntax.number.slice(1) },
      { token: "number.octal", foreground: theme.syntax.number.slice(1) },
      { token: "number.binary", foreground: theme.syntax.number.slice(1) },
      { token: "regexp", foreground: theme.syntax.string.slice(1) },

      // Types, functions, constants and ordinary identifiers.
      { token: "type", foreground: theme.syntax.function.slice(1) },
      { token: "type.identifier", foreground: theme.syntax.variable.slice(1) },
      { token: "type.parameter", foreground: theme.syntax.function.slice(1) },
      { token: "namespace", foreground: theme.syntax.function.slice(1) },
      { token: "function", foreground: theme.syntax.function.slice(1) },
      { token: "function.call", foreground: theme.syntax.function.slice(1) },
      { token: "constant", foreground: theme.syntax.number.slice(1) },
      { token: "constant.numeric", foreground: theme.syntax.number.slice(1) },
      { token: "identifier", foreground: theme.syntax.variable.slice(1) },
      { token: "variable", foreground: theme.syntax.variable.slice(1) },
      { token: "variable.name", foreground: theme.syntax.variable.slice(1) },
      { token: "variable.parameter", foreground: theme.syntax.variable.slice(1) },
      { token: "key", foreground: theme.syntax.keyword.slice(1) },

      // Punctuation and operators.
      { token: "delimiter", foreground: theme.syntax.variable.slice(1) },
      { token: "delimiter.curly", foreground: theme.syntax.variable.slice(1) },
      { token: "delimiter.parenthesis", foreground: theme.syntax.variable.slice(1) },
      { token: "delimiter.square", foreground: theme.syntax.variable.slice(1) },
      { token: "delimiter.angle", foreground: theme.syntax.variable.slice(1) },
      { token: "operator", foreground: theme.syntax.variable.slice(1) },

      // HTML / JSX / CSS.
      { token: "tag", foreground: theme.syntax.keyword.slice(1) },
      { token: "tag.id", foreground: theme.syntax.keyword.slice(1) },
      { token: "tag.class", foreground: theme.syntax.keyword.slice(1) },
      { token: "attribute.name", foreground: theme.syntax.keyword.slice(1) },
      { token: "attribute.value", foreground: theme.syntax.string.slice(1) },
      { token: "metatag", foreground: theme.syntax.comment.slice(1) },
      { token: "doctype", foreground: theme.syntax.comment.slice(1) },
      { token: "annotation", foreground: theme.syntax.keyword.slice(1) },

      // Markdown and fallback error tokens.
      { token: "keyword.md", foreground: theme.syntax.keyword.slice(1), fontStyle: "bold" },
      { token: "string.link.md", foreground: theme.syntax.string.slice(1), fontStyle: "underline" },
      { token: "variable.md", foreground: theme.syntax.variable.slice(1) },
      { token: "invalid", foreground: "f44747", fontStyle: "underline" },
    ],
    colors: {
      "editor.background": theme.editor_background,
      "editor.foreground": theme.text,
      "editorLineNumber.foreground": "#575757",
      "editorLineNumber.activeForeground": theme.text,
      "editor.selectionBackground": theme.text_selection,
      "editor.inactiveSelectionBackground": theme.text_selection,
      "editor.lineHighlightBackground": "#ffffff08",
      "editor.lineHighlightBorder": "#00000000",
      "editorCursor.foreground": theme.accent,
      "editorIndentGuide.background1": "#242424",
      "editorIndentGuide.activeBackground1": "#3d3d3d",
      "editorGutter.background": theme.editor_background,
      "editorGutter.addedBackground": theme.success,
      "editorGutter.modifiedBackground": theme.warning,
      "editorGutter.deletedBackground": "#808080",
      "editorWidget.background": theme.panel,
      "editorWidget.border": theme.border,
      "editorSuggestWidget.background": theme.panel,
      "editorSuggestWidget.border": theme.border,
      "editorSuggestWidget.selectedBackground": theme.active_selection,
      "editorSuggestWidget.highlightForeground": theme.accent,
      "editorHoverWidget.background": theme.panel,
      "editorHoverWidget.border": theme.border,
      "editor.findMatchBackground": theme.text_selection,
      "editor.findMatchHighlightBackground": "#ffffff1f",
      "editorBracketMatch.background": "#ffffff14",
      "editorBracketMatch.border": theme.accent,
      "scrollbarSlider.background": "#ffffff1f",
      "scrollbarSlider.hoverBackground": "#ffffff33",
      "scrollbarSlider.activeBackground": "#ffffff47",
      "minimap.background": theme.editor_background,
      "editorOverviewRuler.border": "#00000000",
      "editorOverviewRuler.addedForeground": theme.success,
      "editorOverviewRuler.modifiedForeground": theme.warning,
      "editorOverviewRuler.deletedForeground": "#808080",
      "editorError.foreground": theme.syntax.keyword,
      "editorWarning.foreground": theme.warning,
      "editorInfo.foreground": theme.accent,
      "menu.background": theme.panel,
      "menu.foreground": theme.text,
      "menu.selectionBackground": theme.hover,
      "menu.border": theme.border,
    },
  });
  monaco.editor.setTheme("zen-dark");
}
