import { ProjectForm } from "./components/ProjectForm";
import { CloseIcon } from "./components/Icons";
import * as lifecycle from "./launcher/api";
import { Updates } from "./launcher/Updates";
import { useEffect, useRef, useState } from "react";
import { MenuBar } from "./components/MenuBar";
import { ActivityBar } from "./components/IdeChrome";
import { Sidebar } from "./components/Sidebar";
import { EditorArea } from "./components/EditorArea";
import { BottomPanel } from "./components/BottomPanel";
import { RightPanel } from "./components/RightPanel";
import { StatusBar } from "./components/IdeChrome";
import { Toasts } from "./components/IdeChrome";
import { SettingsModal } from "./components/SettingsModal";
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
    let previous = "";
    let timer: number | undefined;
    const sync = () => {
      const state = useStore.getState();
      const file = state.activeFile;
      const language = state.openFiles.find(item => item.path === file)?.language ?? null;
      const signature = JSON.stringify([file, language, state.debugActive]);
      if (signature === previous) return;
      previous = signature;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        void api.discordUpdate(file, language, state.debugActive).catch(() => undefined);
      }, 750);
    };
    const unsubscribe = useStore.subscribe(sync);
    sync();
    return () => { unsubscribe(); window.clearTimeout(timer); };
  }, []);

  const [closePrompt, setClosePrompt] = useState(false);
  const [closing, setClosing] = useState(false);
  const [updatesOpen, setUpdatesOpen] = useState(false);
  const [startupError, setStartupError] = useState<string | null>(null);
  const closeBusy = useRef(false);
  const closeProject = async (save: boolean) => {
    if (closeBusy.current) return;
    closeBusy.current = true; setClosing(true);
    try {
      if (save) { await useStore.getState().saveAll(); if (useStore.getState().openFiles.some((file) => file.dirty)) return; }
      await lifecycle.closeProject();
    } catch (error) { useStore.getState().toast(String(error), "error"); }
    finally { closeBusy.current = false; setClosing(false); }
  };
  useEffect(() => {
    let disposed = false; let stop: (() => void) | undefined;
    const request = () => { if (useStore.getState().openFiles.some((file) => file.dirty)) setClosePrompt(true); else void closeProject(false); };
    const off = on("request-close-project", request);
    const offUpdates = on("show-updates", () => setUpdatesOpen(true));
    void api.onEvent("request-close-project", request).then((unlisten) => { if (disposed) unlisten(); else stop = unlisten; });
    return () => { disposed = true; off(); offUpdates(); stop?.(); };
  }, []);

  useEffect(() => {
    registerExtraLanguages();
    registerLspProviders();
    const services = Promise.all([initDebugService(), lspManager.init(), initTaskService()]);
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
              await lifecycle.launch(target.path);
            } else await useStore.getState().openFile(target.path);
          } catch (error) { useStore.getState().toast(String(error), "error"); }
        }
      });
      return opening;
    };
    void (async () => {
      await services;
      await useStore.getState().bootstrap();
      if (!api.isTauri || !alive) return;
      const unlisten = await api.onEvent("open-paths", openPending);
      if (!alive) { unlisten(); return; }
      unlistenPaths = unlisten;
      await openPending();
      await new Promise<void>((resolve) => window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve())));
      if (alive) {
        await lifecycle.ideReady(useStore.getState().workspace ?? "");
        // One background check per IDE process also covers direct project launches.
        void lifecycle.preferences().then(async preferences => {
          if (!preferences.automatic || !alive) return;
          const info = await lifecycle.check(preferences.channel);
          if (alive && info.installable) useStore.getState().toast(`ZenIDE ${info.version} is available. Open Help > Check for Updates.`, "info");
        }).catch(() => undefined);
      }
    })().catch((error) => { if (alive) { setStartupError(String(error)); void lifecycle.ideFailed(String(error)).catch(() => undefined); } });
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
    const handler = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest(".context-menu")) return;
      event.preventDefault();
    };
    window.addEventListener("contextmenu", handler);
    return () => window.removeEventListener("contextmenu", handler);
  }, []);

  if (startupError) return <div className="app"><MenuBar/><div className="empty-panel"><h2>Project initialization failed</h2><p className="launcher-error" role="alert">{startupError}</p><div className="project-form-actions"><button className="primary-button" onClick={() => window.location.reload()}>Retry</button><button className="small-button" onClick={() => void closeProject(false)}>Return to Projects</button></div></div></div>;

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
      {closePrompt && <div className="overlay"><div className="new-project-modal"><div className="settings-header"><h2>Unsaved changes</h2></div><div className="project-modal-body"><p>Save modified files before closing this project?</p><div className="project-form-actions"><button className="small-button" disabled={closing} onClick={() => setClosePrompt(false)}>Cancel</button><button className="small-button" disabled={closing} onClick={() => void closeProject(false)}>Discard and Close</button><button className="primary-button" disabled={closing} onClick={() => void closeProject(true)}>{closing ? "Closing…" : "Save and Close"}</button></div></div></div></div>}
      {updatesOpen && <div className="overlay"><div className="new-project-modal"><div className="settings-header"><h2>ZenIDE Updates</h2><button className="small-button" onClick={() => setUpdatesOpen(false)}>Close</button></div><div className="project-modal-body"><Updates /></div></div></div>}
    </div>
  );
}

// IDE-only project creation dialog.
export function NewProjectModal() {
  const home = useStore((state) => state.home);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const key = (event: KeyboardEvent) => { if (event.key === "Escape" && !busy) useStore.getState().setNewProjectOpen(false); };
    window.addEventListener("keydown", key); return () => window.removeEventListener("keydown", key);
  }, [busy]);
  return <div className="overlay"><div className="new-project-modal"><div className="settings-header"><h2>New Project</h2><button className="icon-button" disabled={busy} title="Close" onClick={() => useStore.getState().setNewProjectOpen(false)}><CloseIcon size={14}/></button></div><div className="project-modal-body"><ProjectForm initialLocation={home} onBusy={setBusy} onCreated={async path => { await lifecycle.launch(path); useStore.getState().setNewProjectOpen(false); }}/></div></div></div>;
}
