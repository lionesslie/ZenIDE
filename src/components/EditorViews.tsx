import { useEffect, useMemo, useState } from "react";
import { goToSymbol } from "../editor/editorService";
import { useStore } from "../store";
import type { OutlineSymbol } from "../types";
import { baseName, joinPath, pathKey, relativePath } from "../utils/path";
import { ChevronRightIcon, CommandIcon, FolderIcon, PlusIcon, SettingsIcon } from "./Icons";
import * as api from "../api";
import { openFolder } from "../actions";
import { launch } from "../launcher/api";
import iconUrl from "../assets/icon.png";

// Breadcrumbs
function symbolAtLine(
  symbols: OutlineSymbol[],
  line: number
): OutlineSymbol | null {
  let best: OutlineSymbol | null = null;
  const visit = (items: OutlineSymbol[]) => {
    for (const item of items) {
      if (
        item.line <= line &&
        (!best || item.line >= best.line)
      ) {
        best = item;
      }
      if (item.children?.length) visit(item.children);
    }
  };
  visit(symbols);
  return best;
}

export function Breadcrumbs() {
  const workspace = useStore((state) => state.workspace);
  const activeFile = useStore((state) => state.activeFile);
  const outline = useStore((state) => state.outline);
  const cursorLine = useStore((state) => state.cursor.line);

  const symbol = useMemo(
    () => symbolAtLine(outline, cursorLine),
    [outline, cursorLine]
  );

  if (!activeFile) return null;

  const insideWorkspace =
    Boolean(workspace) &&
    (pathKey(activeFile) === pathKey(workspace as string) ||
      pathKey(activeFile).startsWith(
        pathKey(workspace as string).replace(/\/+$/, "") + "/"
      ));

  const relative =
    insideWorkspace &&
    workspace &&
    pathKey(activeFile) !== pathKey(workspace)
      ? relativePath(workspace, activeFile)
      : baseName(activeFile);
  const segments = relative.split(/[\\/]/).filter(Boolean);

  const crumbs: { name: string; path: string; isDir: boolean }[] = [];
  if (insideWorkspace && workspace) {
    crumbs.push({
      name: baseName(workspace),
      path: workspace,
      isDir: true,
    });
    let current = workspace;
    segments.forEach((segment, index) => {
      current = joinPath(current, segment);
      crumbs.push({
        name: segment,
        path: current,
        isDir: index < segments.length - 1,
      });
    });
  } else {
    crumbs.push({
      name: baseName(activeFile),
      path: activeFile,
      isDir: false,
    });
  }

  return (
    <div className="breadcrumbs">
      <div className="breadcrumb-trail">
        {crumbs.map((crumb, index) => (
          <span className="breadcrumb-piece" key={crumb.path}>
            {index > 0 && (
              <ChevronRightIcon
                size={11}
                className="breadcrumb-separator"
              />
            )}
            {crumb.isDir ? (
              <button
                className="crumb"
                title={crumb.path}
                onClick={() =>
                  useStore.getState().revealInExplorer(crumb.path, true)
                }
              >
                {crumb.name}
              </button>
            ) : (
              <span
                className={`crumb current ${
                  index === crumbs.length - 1 ? "file" : ""
                }`}
                title={crumb.path}
              >
                {crumb.name}
              </span>
            )}
          </span>
        ))}
        {symbol && (
          <span className="breadcrumb-piece">
            <ChevronRightIcon
              size={11}
              className="breadcrumb-separator"
            />
            <button
              className="crumb crumb-symbol"
              title="Go to Symbol"
              onClick={() => void goToSymbol()}
            >
              {symbol.name}
            </button>
          </span>
        )}
      </div>
      <span className="breadcrumb-spacer" />
      <button
        className="breadcrumb-action"
        title="Go to Symbol (Ctrl+Shift+O)"
        onClick={() => void goToSymbol()}
      >
        <CommandIcon size={12} />
      </button>
    </div>
  );
}

// ImagePreview
export function ImagePreview({ path }: { path: string }) {
  const [source, setSource] = useState("");
  const [error, setError] = useState("");
  const [zoom, setZoom] = useState(1);
  useEffect(() => {
    let disposed = false;
    setSource("");
    setError("");
    setZoom(1);
    void api.readImage(path).then((value) => {
      if (!disposed) setSource(value);
    }).catch((reason) => {
      if (!disposed) setError(String(reason));
    });
    return () => { disposed = true; };
  }, [path]);
  return <div className="image-preview">
    <div className="image-preview-toolbar">
      <span>{baseName(path)}</span>
      <div>
        <button onClick={() => setZoom((value) => Math.max(0.1, value - 0.25))}>−</button>
        <span>{Math.round(zoom * 100)}%</span>
        <button onClick={() => setZoom((value) => Math.min(8, value + 0.25))}>+</button>
        <button onClick={() => setZoom(1)}>Reset</button>
      </div>
    </div>
    <div className="image-preview-canvas">
      {error ? <span>{error}</span> : source ? <img src={source} alt={baseName(path)} style={{ width: `${zoom * 100}%` }} /> : <span>Loading image…</span>}
    </div>
  </div>;
}

// Welcome
const shortcuts: { keys: string; label: string }[] = [
  { keys: "Ctrl+P", label: "Quick open file" },
  { keys: "Ctrl+S", label: "Save" },
  { keys: "Ctrl+Shift+F", label: "Search in project" },
  { keys: "Ctrl+`", label: "Terminal" },
  { keys: "Ctrl+Shift+B", label: "Build" },
  { keys: "F5", label: "Debug" },
];

export function Welcome() {
  const workspace = useStore((state) => state.workspace);
  const recent = useStore((state) => state.recent);
  const project = useStore((state) => state.project);

  return (
    <div className="welcome">
      <div className="welcome-inner">
        <div className="welcome-brand">
          <img src={iconUrl} alt="ZenIDE" className="welcome-logo" />
          <div>
            <h1>ZenIDE</h1>
            <p>A minimal, cross-platform desktop IDE</p>
          </div>
        </div>
        {workspace ? (
          <div className="welcome-section">
            <h2>{project?.name || baseName(workspace)}</h2>
            <p className="welcome-muted">
              Use the explorer to open a file or search with quick open.
            </p>
            <button
              className="primary-button"
              onClick={() => useStore.getState().setQuickOpenOpen(true)}
            >
              <CommandIcon size={14} /> Quick Open (Ctrl+P)
            </button>
          </div>
        ) : (
          <div className="welcome-section">
            <h2>Get Started</h2>
            <div className="welcome-actions">
              <button className="primary-button" onClick={() => void openFolder()}>
                <FolderIcon size={14} /> Open Folder
              </button>
              <button
                className="secondary-button"
                onClick={() => useStore.getState().setNewProjectOpen(true)}
              >
                <PlusIcon size={14} /> New Project
              </button>
              <button
                className="secondary-button"
                onClick={() => useStore.getState().setSettingsOpen(true)}
              >
                <SettingsIcon size={14} /> Settings
              </button>
            </div>
          </div>
        )}
        {recent.length > 0 && (
          <div className="welcome-section">
            <h3>Recent</h3>
            <div className="recent-list">
              {recent.map((path) => (
                <button
                  key={path}
                  className="recent-item"
                  title={path}
                  onClick={() => void launch(path).catch(error => useStore.getState().toast(String(error), "error"))}
                >
                  <FolderIcon size={13} />
                  <span className="recent-name">{baseName(path)}</span>
                  <span className="recent-path">{path}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="welcome-section">
          <h3>Shortcuts</h3>
          <div className="shortcut-grid">
            {shortcuts.map((shortcut) => (
              <div className="shortcut-row" key={shortcut.keys}>
                <span className="shortcut-keys">{shortcut.keys}</span>
                <span>{shortcut.label}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
