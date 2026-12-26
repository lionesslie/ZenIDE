import {
  gitOperation,
  openConfigFile,
  openFolder,
  runAction,
} from "./actions";
import {
  findInFile,
  replaceInFile,
} from "./editor/editorService";
import { useStore } from "./store";
import type { ZenConfig } from "./types";

export interface AppCommand {
  id: string;
  title: string;
  category: string;
  keybinding?: string;
  enabled?: boolean;
  run: () => void | Promise<void>;
}

function toggleEditorOption(
  key: "word_wrap" | "minimap" | "line_numbers" | "auto_save" | "smooth_scrolling",
  label: string
): () => Promise<void> {
  return async () => {
    const state = useStore.getState();
    const config = JSON.parse(JSON.stringify(state.config)) as ZenConfig;
    config.editor[key] = !config.editor[key];
    await state.updateConfig(config);
    state.toast(`${label} ${config.editor[key] ? "on" : "off"}.`, "info");
  };
}

function refreshGit(): void {
  const state = useStore.getState();
  void Promise.all([
    state.refreshGit(),
    state.refreshBranches(),
    state.refreshGitLog(),
  ]);
}

export function getCommands(): AppCommand[] {
  const state = useStore.getState();
  const binding = (action: string) =>
    state.config.keybindings[action] || undefined;
  const hasWorkspace = Boolean(state.workspace);
  const hasActive = Boolean(state.activeFile);
  const hasDirty = state.openFiles.some((file) => file.dirty);
  const isRust = state.project?.kind === "rust";

  const commands: AppCommand[] = [
    // File
    {
      id: "file.open-folder",
      category: "File",
      title: "Open Project…",
      run: openFolder,
    },
    {
      id: "file.new-project",
      category: "File",
      title: "New Project…",
      keybinding: binding("new_project"),
      run: () => runAction("new_project"),
    },
    {
      id: "file.close-project",
      category: "File",
      title: "Close Project",
      enabled: hasWorkspace,
      run: () => runAction("close_project"),
    },
    {
      id: "file.save",
      category: "File",
      title: "Save",
      keybinding: binding("save"),
      enabled: hasActive,
      run: () => runAction("save"),
    },
    {
      id: "file.save-all",
      category: "File",
      title: "Save All",
      keybinding: binding("save_all"),
      enabled: hasDirty,
      run: () => runAction("save_all"),
    },
    {
      id: "file.close-editor",
      category: "File",
      title: "Close Editor",
      keybinding: binding("close_tab"),
      enabled: hasActive,
      run: () => runAction("close_tab"),
    },
    {
      id: "file.settings",
      category: "File",
      title: "Settings",
      keybinding: binding("settings"),
      run: () => runAction("settings"),
    },
    {
      id: "file.open-config",
      category: "File",
      title: "Open Config File",
      run: openConfigFile,
    },
    {
      id: "file.reload-config",
      category: "File",
      title: "Reload Config from Disk",
      keybinding: binding("reload_config"),
      run: () => runAction("reload_config"),
    },

    // Edit
    {
      id: "edit.find",
      category: "Edit",
      title: "Find in File",
      enabled: hasActive,
      run: findInFile,
    },
    {
      id: "edit.replace",
      category: "Edit",
      title: "Replace in File",
      enabled: hasActive,
      run: replaceInFile,
    },
    {
      id: "edit.goto-line",
      category: "Edit",
      title: "Go to Line…",
      keybinding: binding("go_to_line"),
      enabled: hasActive,
      run: () => runAction("go_to_line"),
    },
    {
      id: "edit.goto-symbol",
      category: "Edit",
      title: "Go to Symbol…",
      keybinding: binding("go_to_symbol"),
      enabled: hasActive,
      run: () => runAction("go_to_symbol"),
    },
    {
      id: "edit.format",
      category: "Edit",
      title: "Format Document",
      keybinding: binding("format"),
      enabled: hasActive,
      run: () => runAction("format"),
    },
    {
      id: "edit.word-wrap",
      category: "Edit",
      title: "Toggle Word Wrap",
      run: toggleEditorOption("word_wrap", "Word wrap"),
    },
    {
      id: "edit.minimap",
      category: "Edit",
      title: "Toggle Minimap",
      run: toggleEditorOption("minimap", "Minimap"),
    },
    {
      id: "edit.line-numbers",
      category: "Edit",
      title: "Toggle Line Numbers",
      run: toggleEditorOption("line_numbers", "Line numbers"),
    },
    {
      id: "edit.auto-save",
      category: "Edit",
      title: "Toggle Auto Save",
      run: toggleEditorOption("auto_save", "Auto save"),
    },
    {
      id: "edit.smooth-scrolling",
      category: "Edit",
      title: "Toggle Smooth Scrolling",
      run: toggleEditorOption("smooth_scrolling", "Smooth scrolling"),
    },
    {
      id: "edit.vim",
      category: "Edit",
      title: "Toggle Vim Mode",
      run: () => useStore.getState().toggleVim(),
    },

    // View
    {
      id: "view.explorer",
      category: "View",
      title: "Show Explorer",
      run: () => useStore.getState().setSidebarView("explorer"),
    },
    {
      id: "view.search",
      category: "View",
      title: "Search in Project",
      keybinding: binding("search"),
      run: () => runAction("search"),
    },
    {
      id: "view.search_replace",
      category: "View",
      title: "Replace in Project",
      keybinding: binding("search_replace"),
      run: () => runAction("search_replace"),
    },
    {
      id: "view.git",
      category: "View",
      title: "Show Source Control",
      keybinding: binding("git"),
      run: () => runAction("git"),
    },
    {
      id: "view.debug",
      category: "View",
      title: "Show Debug",
      run: () => useStore.getState().setSidebarView("debug"),
    },
    {
      id: "view.python",
      category: "View",
      title: "Show Python Packages",
      run: () => runAction("python_packages"),
    },
    {
      id: "view.terminal",
      category: "View",
      title: "Toggle Terminal",
      keybinding: binding("toggle_terminal"),
      run: () => runAction("toggle_terminal"),
    },
    {
      id: "view.problems",
      category: "View",
      title: "Show Problems",
      keybinding: binding("problems"),
      run: () => runAction("problems"),
    },
    {
      id: "view.toggle-sidebar",
      category: "View",
      title: "Toggle Sidebar",
      keybinding: binding("toggle_sidebar"),
      run: () => runAction("toggle_sidebar"),
    },
    {
      id: "view.toggle-right-panel",
      category: "View",
      title: "Toggle Right Panel",
      run: () => useStore.getState().toggleRightPanel(),
    },
    {
      id: "view.zen",
      category: "View",
      title: "Toggle Zen Mode",
      keybinding: binding("zen_mode"),
      run: () => runAction("zen_mode"),
    },
    {
      id: "view.zoom-in",
      category: "View",
      title: "Zoom In",
      keybinding: binding("zoom_in"),
      run: () => runAction("zoom_in"),
    },
    {
      id: "view.zoom-out",
      category: "View",
      title: "Zoom Out",
      keybinding: binding("zoom_out"),
      run: () => runAction("zoom_out"),
    },
    {
      id: "view.zoom-reset",
      category: "View",
      title: "Reset Editor Zoom",
      keybinding: binding("zoom_reset"),
      run: () => runAction("zoom_reset"),
    },

    // Build
    {
      id: "build.build",
      category: "Build",
      title: "Build Project",
      keybinding: binding("build"),
      enabled: hasWorkspace,
      run: () => runAction("build"),
    },
    {
      id: "build.run",
      category: "Build",
      title: "Run Project",
      keybinding: binding("run"),
      enabled: hasWorkspace,
      run: () => runAction("run"),
    },
    {
      id: "build.test",
      category: "Build",
      title: "Run Tests",
      enabled: hasWorkspace,
      run: () => runAction("test"),
    },
    {
      id: "build.rust-check",
      category: "Build",
      title: "cargo check",
      enabled: isRust,
      run: () => runAction("rust_check"),
    },
    {
      id: "build.rust-clippy",
      category: "Build",
      title: "cargo clippy",
      enabled: isRust,
      run: () => runAction("rust_clippy"),
    },
    {
      id: "build.rust-fmt",
      category: "Build",
      title: "cargo fmt",
      enabled: isRust,
      run: () => runAction("rust_fmt"),
    },

    // Debug
    {
      id: "debug.start",
      category: "Debug",
      title: "Start Debugging",
      keybinding: binding("debug"),
      enabled: hasWorkspace,
      run: () => runAction("debug"),
    },
    {
      id: "debug.stop",
      category: "Debug",
      title: "Stop Debugging",
      enabled: state.debugActive,
      run: () => runAction("stop_debug"),
    },
    {
      id: "debug.continue",
      category: "Debug",
      title: "Continue",
      enabled: state.debugPaused,
      run: () => runAction("debug_continue"),
    },
    {
      id: "debug.step-over",
      category: "Debug",
      title: "Step Over",
      enabled: state.debugPaused,
      run: () => runAction("debug_next"),
    },
    {
      id: "debug.step-into",
      category: "Debug",
      title: "Step Into",
      enabled: state.debugPaused,
      run: () => runAction("debug_step_in"),
    },
    {
      id: "debug.step-out",
      category: "Debug",
      title: "Step Out",
      enabled: state.debugPaused,
      run: () => runAction("debug_step_out"),
    },
    {
      id: "debug.pause",
      category: "Debug",
      title: "Pause",
      enabled: state.debugActive && !state.debugPaused,
      run: () => runAction("debug_pause"),
    },

    // Git
    {
      id: "git.refresh",
      category: "Git",
      title: "Refresh Source Control",
      enabled: hasWorkspace,
      run: refreshGit,
    },
    {
      id: "git.push",
      category: "Git",
      title: "Git: Push",
      enabled: hasWorkspace,
      run: () => gitOperation("push"),
    },
    {
      id: "git.pull",
      category: "Git",
      title: "Git: Pull",
      enabled: hasWorkspace,
      run: () => gitOperation("pull"),
    },
    {
      id: "git.init",
      category: "Git",
      title: "Git: Initialize Repository",
      enabled: hasWorkspace,
      run: () => gitOperation("init"),
    },

    // Language
    {
      id: "lsp.restart",
      category: "Language",
      title: "Restart Language Servers",
      run: () => runAction("lsp_restart"),
    },
    {
      id: "python.refresh",
      category: "Language",
      title: "Refresh Python Packages",
      enabled: hasWorkspace,
      run: () => runAction("python_packages"),
    },

    // Help
    {
      id: "help.about",
      category: "Help",
      title: "About ZenIDE",
      run: () =>
        useStore
          .getState()
          .toast("ZenIDE 0.1.0 — a fast, focused, cross-platform IDE", "info"),
    },
  ];

  return commands.filter((command) => command.enabled !== false);
}
