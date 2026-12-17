import { useStore } from "../store";
import { getModel } from "../editor/models";
import { languageLabel } from "../utils/language";
import {
  ErrorIcon,
  GitBranchIcon,
  WarningIcon,
} from "./Icons";

export function StatusBar() {
  const workspace = useStore((state) => state.workspace);
  const project = useStore((state) => state.project);
  const git = useStore((state) => state.git);
  const cursor = useStore((state) => state.cursor);
  const activeFile = useStore((state) => state.activeFile);
  const openFiles = useStore((state) => state.openFiles);
  const allProblems = useStore((state) => state.problems);
  const showDiagnostics = useStore((state) => state.config.ui.show_diagnostics);
  const problems = showDiagnostics ? allProblems : [];
  const vimMode = useStore((state) => state.config.editor.vim_mode);
  const editorFontSize = useStore((state) => state.config.editor.font_size);
  const editorZoom = useStore((state) => state.editorZoom);
  const debugActive = useStore((state) => state.debugActive);
  const debugPaused = useStore((state) => state.debugPaused);

  const active = openFiles.find((file) => file.path === activeFile);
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
            <span className="status-item">{languageLabel(active?.language ?? "plaintext")}</span>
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
