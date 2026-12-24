import { useEffect } from "react";
import { MenuBar } from "./components/MenuBar";
import { ActivityBar } from "./components/ActivityBar";
import { Sidebar } from "./components/Sidebar";
import { EditorArea } from "./components/EditorArea";
import { BottomPanel } from "./components/BottomPanel";
import { RightPanel } from "./components/RightPanel";
import { StatusBar } from "./components/StatusBar";
import { Toasts } from "./components/Toasts";
import { SettingsModal } from "./components/SettingsModal";
import { NewProjectModal } from "./components/NewProjectModal";
import { QuickOpen } from "./components/QuickOpen";
import { CommandPalette } from "./components/CommandPalette";
import { DiffModal } from "./components/DiffModal";
import * as api from "./api";
import { on } from "./bus";
import { useStore } from "./store";
import { matchesBinding, runAction } from "./actions";
import { registerExtraLanguages } from "./editor/languages";
import { registerLspProviders } from "./lsp/providers";
import { lspManager } from "./lsp/LspManager";
import { initTaskService } from "./services/taskService";
import { initDebugService } from "./services/debugService";
import { baseName, pathKey } from "./utils/path";
import type { ZenConfig } from "./types";

export default function App() {
  const workspace = useStore((state) => state.workspace);
  const sidebarVisible = useStore((state) => state.sidebarVisible);
  const rightPanelVisible = useStore((state) => state.rightPanelVisible);
  const settingsOpen = useStore((state) => state.settingsOpen);
  const newProjectOpen = useStore((state) => state.newProjectOpen);
  const quickOpenOpen = useStore((state) => state.quickOpenOpen);
  const commandPaletteOpen = useStore((state) => state.commandPaletteOpen);
  const diff = useStore((state) => state.diff);

  useEffect(() => {
    registerExtraLanguages();
    registerLspProviders();
    void initDebugService();
    void lspManager.init();
    void initTaskService();
    let alive = true;
    let unlistenPaths: (() => void) | undefined;
    let opening = Promise.resolve();
    const openPending = () => {
      opening = opening.then(async () => {
        for (const target of await api.takeOpenPaths()) {
          if (!alive) return;
          // The native command validates existence and preserves each argument.
          try {
            if (target.is_dir) {
              const state = useStore.getState();
              if (state.openFiles.some((file) => file.dirty)) {
                if (!window.confirm("Save modified files before opening this folder? Cancel keeps your current workspace.")) continue;
                await state.saveAll();
                if (useStore.getState().openFiles.some((file) => file.dirty)) continue;
              }
              await useStore.getState().setWorkspace(target.path);
            } else await useStore.getState().openFile(target.path);
          } catch (error) { useStore.getState().toast(String(error), "error"); }
        }
      }).catch((error) => console.error("Open file request failed", error));
    };
    void (async () => {
      await useStore.getState().bootstrap();
      if (!api.isTauri || !alive) return;
      const unlisten = await api.onEvent("open-paths", openPending);
      if (!alive) { unlisten(); return; }
      unlistenPaths = unlisten;
      openPending();
    })();
    return () => {
      alive = false;
      unlistenPaths?.();
      void lspManager.shutdownAll();
    };
  }, []);

  useEffect(() => {
    const unlisteners: (() => void)[] = [];
    let cancelled = false;
    let fsRefreshTimer: number | undefined;
    let fsGitTimer: number | undefined;
    void api
      .onEvent<ZenConfig>("config-changed", (config) => {
        useStore.getState().applyConfig(config);
      })
      .then((unlisten) => {
        if (cancelled) unlisten();
        else unlisteners.push(unlisten);
      });
    void api
      .onEvent<{ path: string; root: string; structure_changed: boolean }>("fs-changed", (event) => {
        if (event.structure_changed) {
          if (fsRefreshTimer !== undefined) window.clearTimeout(fsRefreshTimer);
          fsRefreshTimer = window.setTimeout(() => {
            useStore.getState().refreshTree();
          }, 120);
        }
        // Auto-save writes fire fs events continuously while typing. Running
        // `git status` on every write makes the editor feel sluggish, so keep
        // source-control refreshes on a slower, quiet debounce.
        if (fsGitTimer !== undefined) window.clearTimeout(fsGitTimer);
        fsGitTimer = window.setTimeout(() => {
          if (document.visibilityState === "visible") {
            void useStore.getState().refreshGit();
          }
        }, 1500);
      })
      .then((unlisten) => {
        if (cancelled) unlisten();
        else unlisteners.push(unlisten);
      });
    const offClose = on("file-closed", (path: string) => lspManager.didClose(path));
    const offSave = on("file-saved", (path: string) => lspManager.didSave(path));
    const offWorkspace = on("workspace-changed", () => {
      void lspManager.shutdownAll();
    });
    return () => {
      cancelled = true;
      if (fsRefreshTimer !== undefined) window.clearTimeout(fsRefreshTimer);
      if (fsGitTimer !== undefined) window.clearTimeout(fsGitTimer);
      offClose();
      offSave();
      offWorkspace();
      for (const unlisten of unlisteners) unlisten();
    };
  }, []);

  useEffect(() => {
    let previous = new Map<string, string>();
    const sync = () => {
      const openFiles = useStore.getState().openFiles;
      const current = new Map<string, string>();
      for (const file of openFiles) {
        const key = pathKey(file.path);
        current.set(key, file.language);
        if (previous.get(key) !== file.language) {
          if (previous.has(key)) lspManager.didClose(file.path);
          void lspManager.openFile(file.path, file.language);
        }
      }
      previous = current;
    };
    sync();
    let lastOpenFiles = useStore.getState().openFiles;
    const unsubscribe = useStore.subscribe((state) => {
      if (state.openFiles === lastOpenFiles) return;
      lastOpenFiles = state.openFiles;
      sync();
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    let signature = JSON.stringify(useStore.getState().config.lsp);
    let timer: number | undefined;
    const unsubscribe = useStore.subscribe((state) => {
      const next = JSON.stringify(state.config.lsp);
      if (signature === next) return;
      signature = next;
      if (timer !== undefined) window.clearTimeout(timer);
      timer = window.setTimeout(() => { void lspManager.reopenAll(); }, 250);
    });
    return () => { unsubscribe(); if (timer !== undefined) window.clearTimeout(timer); };
  }, []);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const state = useStore.getState();
      if (
        state.settingsOpen ||
        state.newProjectOpen ||
        state.quickOpenOpen ||
        state.commandPaletteOpen ||
        state.diff
      ) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (target?.closest(".terminal-panel") && !matchesBinding(event, state.config.keybindings.toggle_terminal)) return;
      if (target) {
        const tag = target.tagName;
        const isField =
          tag === "INPUT" ||
          tag === "TEXTAREA" ||
          tag === "SELECT" ||
          target.isContentEditable;
        const hasModifier = event.ctrlKey || event.metaKey || event.altKey;
        const isFunctionKey = /^F\d{1,2}$/.test(event.key);
        if (isField && !hasModifier && !isFunctionKey) {
          return;
        }
      }
      for (const [action, binding] of Object.entries(state.config.keybindings)) {
        if (matchesBinding(event, binding)) {
          event.preventDefault();
          event.stopPropagation();
          void runAction(action);
          return;
        }
      }
    };
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, []);

  useEffect(() => {
    document.title = workspace ? `ZenIDE — ${baseName(workspace)}` : "ZenIDE";
  }, [workspace]);

  useEffect(() => {
    if (!api.isTauri) return;
    let timer: number | undefined;
    let previous = "";
    const update = () => {
      const state = useStore.getState();
      if (!state.ready) return;
      const file = state.openFiles.find((item) => item.path === state.activeFile);
      const runningTask = [...state.tasks].reverse().find((task) => task.running);
      const activity: api.DiscordContext = {
        project: state.workspace ? baseName(state.workspace) : null,
        file: state.activeFile ? baseName(state.activeFile) : null,
        language: file?.language ?? state.project?.kind ?? null,
        task: runningTask?.name ?? null,
        debug_active: state.debugActive,
        debug_paused: state.debugPaused,
      };
      const signature = JSON.stringify(activity);
      if (signature !== previous) {
        previous = signature;
        void api.discordUpdate(activity).catch(() => undefined);
      }
    };
    const schedule = () => {
      if (timer !== undefined) window.clearTimeout(timer);
      timer = window.setTimeout(update, 700);
    };
    update();
    let previousState = useStore.getState();
    const unsubscribe = useStore.subscribe((state) => {
      if (state.ready !== previousState.ready || state.workspace !== previousState.workspace || state.activeFile !== previousState.activeFile ||
           state.project !== previousState.project || state.debugActive !== previousState.debugActive ||
           state.debugPaused !== previousState.debugPaused ||
          state.tasks !== previousState.tasks || state.openFiles !== previousState.openFiles) schedule();
      previousState = state;
    });
    return () => {
      unsubscribe();
      if (timer !== undefined) window.clearTimeout(timer);
      void api.discordUpdate(null).catch(() => undefined);
    };
  }, []);

  useEffect(() => {
    const handler = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest(".context-menu")) return;
      event.preventDefault();
    };
    window.addEventListener("contextmenu", handler);
    return () => window.removeEventListener("contextmenu", handler);
  }, []);

  return (
    <div className="app">
      <MenuBar />
      <div className="app-body">
        <ActivityBar />
        {sidebarVisible && <Sidebar />}
        <div className="main-column">
          <EditorArea />
          <BottomPanel />
        </div>
        {rightPanelVisible && <RightPanel />}
      </div>
      <StatusBar />
      <Toasts />
      {settingsOpen && <SettingsModal />}
      {newProjectOpen && <NewProjectModal />}
      {quickOpenOpen && <QuickOpen />}
      {commandPaletteOpen && <CommandPalette />}
      {diff && <DiffModal />}
    </div>
  );
}
