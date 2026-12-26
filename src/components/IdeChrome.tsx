import { useStore } from "../store";
import { getModel } from "../editor/models";
import type { SidebarView } from "../types";
import { BugIcon, FilesIcon, GitBranchIcon, PythonIcon, SearchIcon, SettingsIcon, ErrorIcon, WarningIcon, CloseIcon, InfoIcon } from "./Icons";

// ActivityBar
const views: { id: SidebarView; label: string; icon: JSX.Element }[] = [
  { id: "explorer", label: "Explorer", icon: <FilesIcon size={22} /> },
  { id: "search", label: "Search", icon: <SearchIcon size={22} /> },
  { id: "git", label: "Source Control", icon: <GitBranchIcon size={22} /> },
  { id: "debug", label: "Debug", icon: <BugIcon size={22} /> },
  { id: "python", label: "Python", icon: <PythonIcon size={22} /> },
];

export function ActivityBar() {
  const sidebarView = useStore((state) => state.sidebarView);
  const sidebarVisible = useStore((state) => state.sidebarVisible);
  const debugActive = useStore((state) => state.debugActive);
  const gitCount = useStore(
    (state) => state.git?.entries.length ?? 0
  );

  return (
    <div className="activity-bar">
      <div className="activity-top">
        {views.map((view) => (
          <button
            key={view.id}
            className={`activity-button ${
              sidebarVisible && sidebarView === view.id ? "active" : ""
            }`}
            title={view.label}
            onClick={() => useStore.getState().toggleSidebarView(view.id)}
          >
            {view.icon}
            {view.id === "git" && gitCount > 0 && (
              <span className="activity-badge">{gitCount}</span>
            )}
            {view.id === "debug" && debugActive && (
              <span className="activity-badge debug" />
            )}
          </button>
        ))}
      </div>
      <div className="activity-bottom">
        <button
          className="activity-button"
          title="Settings"
          onClick={() => useStore.getState().setSettingsOpen(true)}
        >
          <SettingsIcon size={19} />
        </button>
      </div>
    </div>
  );
}

// StatusBar
export function StatusBar() {
  const workspace = useStore((state) => state.workspace);
  const project = useStore((state) => state.project);
  const git = useStore((state) => state.git);
  const cursor = useStore((state) => state.cursor);
  const activeFile = useStore((state) => state.activeFile);
  const allProblems = useStore((state) => state.problems);
  const showDiagnostics = useStore((state) => state.config.ui.show_diagnostics);
  const problems = showDiagnostics ? allProblems : [];
  const vimMode = useStore((state) => state.config.editor.vim_mode);
  const editorFontSize = useStore((state) => state.config.editor.font_size);
  const editorZoom = useStore((state) => state.editorZoom);
  const debugActive = useStore((state) => state.debugActive);
  const debugPaused = useStore((state) => state.debugPaused);

  const model = activeFile ? getModel(activeFile) : null;
  const eol = model?.getEOL() === "\r\n" ? "CRLF" : "LF";
  const errors = problems.filter((problem) => problem.severity === 1).length;
  const warnings = problems.filter((problem) => problem.severity === 2).length;

  return (
    <footer className="statusbar">
      <div className="status-left">
        {workspace && (
          <span className="status-item" title={workspace}>
            {workspace.split(/[\\/]/).filter(Boolean).pop()}
          </span>
        )}
        {project && (
          <span className={`status-item project-kind kind-${project.kind}`}>
            {project.kind === "cpp" ? "C++" : project.kind}
          </span>
        )}
        {git?.is_repo && (
          <button
            className="status-item status-button"
            title="Open source control"
            onClick={() => useStore.getState().setSidebarView("git")}
          >
            <GitBranchIcon size={12} />
            <span>{git.branch || "HEAD"}</span>
            {git.entries.length > 0 && (
              <span className="status-change-count">{git.entries.length}</span>
            )}
          </button>
        )}
        {debugActive && (
          <span className={`status-item debug-status ${debugPaused ? "paused" : "running"}`}>
            {debugPaused ? "Paused" : "Debugging"}
          </span>
        )}
      </div>
      <div className="status-right">
        {activeFile && (
          <>
            <span className="status-item">
              Ln {cursor.line}, Col {cursor.column}
            </span>
            <span className="status-item">{eol}</span>
            <span className="status-item">UTF-8</span>
            <button
              className="status-item status-button"
              title="Editor font size — click to reset zoom"
              onClick={() => useStore.getState().setEditorZoom(0)}
            >
              {Math.max(8, Math.min(40, editorFontSize + editorZoom))}px
            </button>
          </>
        )}
        {vimMode && <span className="status-item vim-indicator">VIM</span>}
        <button
          className="status-item status-button"
          title="Problems"
          onClick={() => useStore.getState().toggleBottom("problems")}
        >
          <ErrorIcon size={12} /> {errors}
          <WarningIcon size={12} /> {warnings}
        </button>
      </div>
    </footer>
  );
}

// Toasts
export function Toasts() {
  const toasts = useStore((state) => state.toasts);
  const dismiss = useStore((state) => state.dismissToast);

  if (toasts.length === 0) return null;

  return (
    <div className="toasts">
      {toasts.map((toast) => (
        <div className={`toast ${toast.kind}`} key={toast.id} role="status">
          <span className="toast-icon">
            {toast.kind === "error" ? (
              <ErrorIcon size={15} />
            ) : (
              <InfoIcon size={15} />
            )}
          </span>
          <span className="toast-message">{toast.message}</span>
          <button
            className="toast-close"
            title="Close"
            onClick={() => dismiss(toast.id)}
          >
            <CloseIcon size={12} />
          </button>
        </div>
      ))}
    </div>
  );
}
