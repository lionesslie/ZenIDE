import { useEffect, useState } from "react";
import { useStore } from "../store";
import { emit, on } from "../bus";
import { canUndoFileOperation } from "../fileUndo";
import { FileTree } from "./FileTree";
import { SearchPanel } from "./SearchPanel";
import { GitPanel } from "./GitPanel";
import { DebugPanel } from "./DebugPanel";
import { PythonPanel } from "./PythonPanel";
import {
  CloseIcon,
  FolderOpenIcon,
  NewFileIcon,
  NewFolderIcon,
  RefreshIcon,
  UndoIcon,
} from "./Icons";
import {
  createFileIn,
  createFolderIn,
  openFolder,
} from "../actions";

const titles: Record<string, string> = {
  explorer: "EXPLORER",
  search: "SEARCH",
  git: "SOURCE CONTROL",
  debug: "DEBUG",
  python: "PYTHON",
};

export function Sidebar() {
  const [canUndo, setCanUndo] = useState(canUndoFileOperation);
  useEffect(() => on("file-undo-changed", setCanUndo), []);
  const view = useStore((state) => state.sidebarView);
  const workspace = useStore((state) => state.workspace);
  const currentFolder = useStore((state) => state.currentFolder);
  const width = useStore((state) => state.config.ui.sidebar_width);
  const targetFolder = currentFolder ?? workspace;

  return (
    <div className="sidebar" style={{ width }}>
      <div className="sidebar-header">
        <span className="sidebar-title">{titles[view]}</span>
        <div className="sidebar-actions">
          {view === "explorer" && (
            <>
              <button className="icon-button small" title="Undo file operation (Ctrl+Z in Explorer)"
                disabled={!canUndo} onClick={() => emit("undo-file-operation")}>
                <UndoIcon size={14} />
              </button>
              <button
                className="icon-button small"
                  title="New file"
                disabled={!targetFolder}
                onClick={() => {
                  if (targetFolder) void createFileIn(targetFolder);
                }}
              >
                <NewFileIcon size={14} />
              </button>
              <button
                className="icon-button small"
                  title="New folder"
                disabled={!targetFolder}
                onClick={() => {
                  if (targetFolder) void createFolderIn(targetFolder);
                }}
              >
                <NewFolderIcon size={14} />
              </button>
            </>
          )}
          {view === "git" && (
            <button
              className="icon-button small"
              title="Refresh"
              onClick={() => {
                const state = useStore.getState();
                void Promise.all([
                  state.refreshGit(),
                  state.refreshBranches(),
                  state.refreshGitLog(),
                ]);
              }}
            >
              <RefreshIcon size={14} />
            </button>
          )}
          <button
            className="icon-button small"
              title="Close panel"
            onClick={() => useStore.getState().setSidebarVisible(false)}
          >
            <CloseIcon size={14} />
          </button>
        </div>
      </div>
      {view === "explorer" && workspace && (
        <div className="workspace-row" title={workspace}>
          <span className="workspace-name">
            {workspace.split(/[\\/]/).filter(Boolean).pop()}
          </span>
          <button
            className="icon-button small"
            title="Open another folder"
            onClick={() => void openFolder()}
          >
            <FolderOpenIcon size={14} />
          </button>
        </div>
      )}
      <div className="sidebar-body">
        {view === "explorer" && <FileTree />}
        {view === "search" && <SearchPanel />}
        {view === "git" && <GitPanel />}
        {view === "debug" && <DebugPanel />}
        {view === "python" && <PythonPanel />}
      </div>
    </div>
  );
}
