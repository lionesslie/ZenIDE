import { useEffect, useMemo, useRef, useState } from "react";
import * as api from "../api";
import { on } from "../bus";
import { useStore } from "../store";
import { createFileIn, createFolderIn, openFolder } from "../actions";
import {
  baseName,
  dirName,
  isSubPath,
  joinPath,
  pathKey,
  relativePath,
} from "../utils/path";
import type { FileEntry, GitEntry } from "../types";
import {
  ChevronDownIcon,
  ChevronRightIcon,
  CopyIcon,
  DuplicateIcon,
  FileIcon,
  FolderIcon,
  FolderOpenIcon,
  NewFileIcon,
  NewFolderIcon,
  PasteIcon,
  PencilIcon,
  TrashIcon,
} from "./Icons";

interface ProblemSummary {
  errors: number;
  warnings: number;
}

interface ContextMenuState {
  x: number;
  y: number;
  entry: FileEntry | null;
}

interface PendingCreate { kind: "file" | "folder"; dir: string; }

function InlineCreate({ request, depth, done }: { request: PendingCreate; depth: number; done: () => void }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const value = name.trim();
    if (!value) { done(); return; }
    if (/[\\/:*?"<>|]/.test(value) || value === "." || value === "..") {
      useStore.getState().toast("Enter a valid file or folder name.", "error");
      return;
    }
    setBusy(true);
    const target = joinPath(request.dir, value);
    try {
      if (request.kind === "file") {
        await api.createFile(target);
        await useStore.getState().openFile(target);
      } else {
        if (await api.pathExists(target)) throw new Error("A folder with that name already exists.");
        await api.createDir(target);
      }
      useStore.getState().refreshTree();
      void useStore.getState().refreshGit();
      done();
    } catch (error) {
      useStore.getState().toast(String(error), "error");
      setBusy(false);
    }
  };
  return <div className="tree-row tree-inline-create" style={{ paddingLeft: 8 + depth * 12 }} onClick={(event) => event.stopPropagation()}>
    <span className="tree-chevron-spacer" />
    <span className="tree-icon">{request.kind === "file" ? <NewFileIcon size={14} /> : <NewFolderIcon size={14} />}</span>
    <input autoFocus disabled={busy} value={name} placeholder={request.kind === "file" ? "name.ext" : "Folder name"}
      onChange={(event) => setName(event.target.value)}
      onKeyDown={(event) => { event.stopPropagation(); if (event.key === "Enter") void save(); if (event.key === "Escape") done(); }} />
  </div>;
}

interface TreeNodeProps {
  entry: FileEntry;
  depth: number;
  gitMap: Map<string, GitEntry>;
  problemMap: Map<string, ProblemSummary>;
  selectedPath: string | null;
  onSelect: (entry: FileEntry) => void;
  onContextMenu: (event: React.MouseEvent, entry: FileEntry) => void;
  onMove: (source: string, targetDir: string) => Promise<void>;
  pendingCreate: PendingCreate | null;
  finishCreate: () => void;
}

function gitClass(status: string): string {
  switch (status) {
    case "A":
      return "added";
    case "D":
      return "deleted";
    case "R":
      return "renamed";
    case "U":
    case "?":
      return "untracked";
    case "M":
    default:
      return "modified";
  }
}

function sameEntries(a: FileEntry[], b: FileEntry[]): boolean {
  return (
    a.length === b.length &&
    a.every(
      (entry, index) =>
        entry.path === b[index].path &&
        entry.name === b[index].name &&
        entry.is_dir === b[index].is_dir
    )
  );
}

function splitExtension(name: string): [string, string] {
  const index = name.lastIndexOf(".");
  if (index <= 0) return [name, ""];
  return [name.slice(0, index), name.slice(index)];
}

async function uniqueCopyTarget(dir: string, source: string): Promise<string> {
  const name = baseName(source);
  const [stem, extension] = splitExtension(name);
  for (let index = 1; index < 1000; index += 1) {
    const suffix = index === 1 ? " copy" : ` copy ${index}`;
    const candidate = joinPath(dir, `${stem}${suffix}${extension}`);
    if (!(await api.pathExists(candidate))) return candidate;
  }
  throw new Error("Could not find an available copy name.");
}

let draggingExplorerPath: string | null = null;

function isFileDrag(event: React.DragEvent): boolean {
  return (
    draggingExplorerPath !== null ||
    Array.from(event.dataTransfer.types).includes("application/x-zen-file")
  );
}

function TreeNode({
  entry,
  depth,
  gitMap,
  problemMap,
  selectedPath,
  onSelect,
  onContextMenu,
  onMove,
  pendingCreate,
  finishCreate,
}: TreeNodeProps) {
  const [expanded, setExpanded] = useState(false);
  const [children, setChildren] = useState<FileEntry[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const rowRef = useRef<HTMLDivElement>(null);
  const expandTimer = useRef<number | null>(null);
  const treeVersion = useStore((state) => state.treeVersion);
  const activeFile = useStore((state) => state.activeFile);
  const revealRequest = useStore((state) => state.revealRequest);
  const isActive =
    !entry.is_dir &&
    activeFile !== null &&
    pathKey(activeFile) === pathKey(entry.path);
  const isSelected =
    selectedPath !== null && pathKey(selectedPath) === pathKey(entry.path);
  const isRevealed =
    revealRequest !== null &&
    pathKey(entry.path) === pathKey(revealRequest.path);
  const gitEntry = gitMap.get(pathKey(entry.path));
  const problems = problemMap.get(pathKey(entry.path));

  const loadChildren = async () => {
    const showLoading = children === null;
    if (showLoading) setLoading(true);
    try {
      const entries = await api.listDir(entry.path);
      setChildren((previous) =>
        previous && sameEntries(previous, entries) ? previous : entries
      );
    } catch {
      if (showLoading) setChildren([]);
    } finally {
      if (showLoading) setLoading(false);
    }
  };

  useEffect(() => {
    if (expanded) {
      void loadChildren();
    }
  }, [expanded, treeVersion]);

  useEffect(() => {
    if (entry.is_dir && pendingCreate && isSubPath(entry.path, pendingCreate.dir)) setExpanded(true);
  }, [pendingCreate]);

  useEffect(() => {
    if (!revealRequest) return;
    if (entry.is_dir && isSubPath(entry.path, revealRequest.path)) {
      setExpanded(true);
    }
    if (pathKey(entry.path) === pathKey(revealRequest.path)) {
      window.setTimeout(() => {
        rowRef.current?.scrollIntoView({ block: "nearest" });
      }, 60);
    }
  }, [revealRequest?.nonce]);

  const handleClick = () => {
    onSelect(entry);
    if (entry.is_dir) {
      useStore.getState().setCurrentFolder(entry.path);
      setExpanded((value) => !value);
    } else {
      void useStore.getState().openFile(entry.path);
    }
  };

  const handleDrop = async (event: React.DragEvent) => {
    if (expandTimer.current !== null) window.clearTimeout(expandTimer.current);
    event.preventDefault();
    event.stopPropagation();
    setDragOver(false);
    const source = event.dataTransfer.getData("application/x-zen-file");
    draggingExplorerPath = null;
    if (!source) return;
    const targetDir = entry.is_dir ? entry.path : dirName(entry.path);
    await onMove(source, targetDir);
    if (entry.is_dir) setExpanded(true);
  };

  return (
    <div>
      <div
        ref={rowRef}
        className={`tree-row ${isActive ? "active" : ""} ${
          isSelected ? "selected" : ""
        } ${isRevealed ? "revealed" : ""} ${
          dragOver && entry.is_dir ? "drop-target" : ""
        }`}
        style={{ paddingLeft: 8 + depth * 12 }}
        onClick={handleClick}
        onContextMenu={(event) => {
          event.preventDefault();
          event.stopPropagation();
          onSelect(entry);
          onContextMenu(event, entry);
        }}
        draggable
        onDragStart={(event) => {
          draggingExplorerPath = entry.path;
          event.dataTransfer.setData("application/x-zen-file", entry.path);
          event.dataTransfer.effectAllowed = "move";
        }}
        onDragEnd={() => {
          if (expandTimer.current !== null) window.clearTimeout(expandTimer.current);
          draggingExplorerPath = null;
          setDragOver(false);
        }}
        onDragOver={(event) => {
          if (!isFileDrag(event)) return;
          event.preventDefault();
          event.stopPropagation();
          event.dataTransfer.dropEffect = "move";
          if (entry.is_dir) {
            setDragOver(true);
            if (!expanded && expandTimer.current === null) {
              expandTimer.current = window.setTimeout(() => { setExpanded(true); expandTimer.current = null; }, 600);
            }
          }
        }}
        onDragLeave={(event) => {
          if (
            !event.currentTarget.contains(event.relatedTarget as Node | null)
          ) {
            setDragOver(false);
            if (expandTimer.current !== null) { window.clearTimeout(expandTimer.current); expandTimer.current = null; }
          }
        }}
        onDrop={(event) => void handleDrop(event)}
        title={entry.path}
      >
        {entry.is_dir ? (
          expanded ? (
            <ChevronDownIcon size={12} className="tree-chevron" />
          ) : (
            <ChevronRightIcon size={12} className="tree-chevron" />
          )
        ) : (
          <span className="tree-chevron-spacer" />
        )}
        <span className="tree-icon">
          {entry.is_dir ? (
            expanded ? (
              <FolderOpenIcon size={14} />
            ) : (
              <FolderIcon size={14} />
            )
          ) : (
            <FileIcon name={entry.name} size={14} />
          )}
        </span>
        <span className="tree-name">{entry.name}</span>
        {problems && problems.errors > 0 && (
          <span className="tree-problem error" title={`${problems.errors} errors`}>
            {problems.errors}
          </span>
        )}
        {problems && problems.errors === 0 && problems.warnings > 0 && (
          <span className="tree-problem warning" title={`${problems.warnings} warnings`}>
            {problems.warnings}
          </span>
        )}
        {gitEntry && (
          <span
            className={`tree-git git-${gitClass(gitEntry.status)}`}
            title={`Git: ${gitEntry.status}`}
          >
            {gitEntry.status === "?" ? "U" : gitEntry.status}
          </span>
        )}
      </div>
      {entry.is_dir && expanded && (
        <div>
          {loading && (
            <div
              className="tree-loading"
              style={{ paddingLeft: 20 + depth * 12 }}
            >
              loading…
            </div>
          )}
          {!loading &&
            children?.map((child) => (
              <TreeNode
                key={child.path}
                entry={child}
                depth={depth + 1}
                gitMap={gitMap}
                problemMap={problemMap}
                selectedPath={selectedPath}
                onSelect={onSelect}
                onContextMenu={onContextMenu}
                onMove={onMove}
                pendingCreate={pendingCreate}
                finishCreate={finishCreate}
              />
            ))}
          {pendingCreate && pathKey(pendingCreate.dir) === pathKey(entry.path) &&
            <InlineCreate key={`${pendingCreate.kind}:${pendingCreate.dir}`} request={pendingCreate} depth={depth + 1} done={finishCreate} />}
          {!loading && children && children.length === 0 && (
            <div
              className="tree-empty"
              style={{ paddingLeft: 20 + depth * 12 }}
            >
              empty
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function FileTree() {
  const workspace = useStore((state) => state.workspace);
  const currentFolder = useStore((state) => state.currentFolder);
  const treeVersion = useStore((state) => state.treeVersion);
  const git = useStore((state) => state.git);
  const problems = useStore((state) => state.problems);
  const showDiagnostics = useStore((state) => state.config.ui.show_diagnostics);
  const fileClipboard = useStore((state) => state.fileClipboard);
  const [entries, setEntries] = useState<FileEntry[]>([]);
  const [error, setError] = useState("");
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [selectedEntry, setSelectedEntry] = useState<FileEntry | null>(null);
  const [rootDragOver, setRootDragOver] = useState(false);
  const [pendingCreate, setPendingCreate] = useState<PendingCreate | null>(null);
  const treeRef = useRef<HTMLDivElement>(null);

  const load = async () => {
    if (!workspace) {
      setEntries([]);
      return;
    }
    try {
      const items = await api.listDir(workspace);
      setEntries((previous) =>
        sameEntries(previous, items) ? previous : items
      );
      setError("");
    } catch (loadError) {
      setError(String(loadError));
      setEntries([]);
    }
  };

  useEffect(() => {
    void load();
  }, [workspace, treeVersion]);

  useEffect(() => on("create-entry", (request: PendingCreate) => setPendingCreate(request)), []);

  useEffect(() => {
    if (!workspace) return;
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      useStore.getState().refreshTree();
    };
    const interval = window.setInterval(refresh, 2500);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [workspace]);

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    window.addEventListener("click", close);
    window.addEventListener("contextmenu", close);
    window.addEventListener("blur", close);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("contextmenu", close);
      window.removeEventListener("blur", close);
    };
  }, [contextMenu]);

  const gitMap = useMemo(() => {
    const map = new Map<string, GitEntry>();
    if (!workspace || !git?.entries) return map;
    for (const entry of git.entries) {
      map.set(pathKey(joinPath(workspace, entry.path)), entry);
    }
    return map;
  }, [git, workspace]);

  const problemMap = useMemo(() => {
    const map = new Map<string, ProblemSummary>();
    for (const problem of showDiagnostics ? problems : []) {
      const key = pathKey(problem.path);
      const summary = map.get(key) ?? { errors: 0, warnings: 0 };
      if (problem.severity === 1) summary.errors += 1;
      if (problem.severity === 2) summary.warnings += 1;
      map.set(key, summary);
    }
    return map;
  }, [problems, showDiagnostics]);

  const refresh = () => {
    useStore.getState().refreshTree();
    void useStore.getState().refreshGit();
  };

  const copyEntry = (entry: FileEntry) => {
    useStore.getState().setFileClipboard([entry.path]);
    useStore
      .getState()
      .toast(`Copied "${entry.name}".`, "info");
  };

  const copyPathText = async (entry: FileEntry) => {
    try {
      await navigator.clipboard.writeText(entry.path);
      useStore.getState().toast("Path copied.", "success");
    } catch {
      useStore.getState().toast("Clipboard is unavailable.", "error");
    }
  };

  const copySourcesInto = async (sources: string[], targetDir: string) => {
    if (sources.length === 0) return;
    let copied = 0;
    for (const source of sources) {
      try {
        if (!(await api.pathExists(source))) {
          useStore.getState().toast(`Missing: ${source}`, "error");
          continue;
        }
        if (isSubPath(source, targetDir)) {
          useStore
            .getState()
            .toast("A folder cannot be copied into itself.", "error");
          continue;
        }
        const target = await uniqueCopyTarget(targetDir, source);
        await api.copyPath(source, target);
        copied += 1;
      } catch (copyError) {
        useStore.getState().toast(String(copyError), "error");
      }
    }
    if (copied > 0) {
      refresh();
      await useStore.getState().refreshProject();
      useStore
        .getState()
        .toast(`${copied} item(s) pasted.`, "success");
    }
  };

  const pasteInto = (targetDir: string) => {
    const sources = useStore.getState().fileClipboard;
    if (sources.length === 0) return;
    void copySourcesInto(sources, targetDir);
  };

  const duplicateEntry = (entry: FileEntry) => {
    void copySourcesInto([entry.path], dirName(entry.path));
  };

  const renameEntry = async (entry: FileEntry) => {
    const name = window.prompt("New name:", entry.name);
    if (!name?.trim() || name.trim() === entry.name) return;
    const target = joinPath(dirName(entry.path), name.trim());
    try {
      await api.renamePath(entry.path, target);
      useStore.getState().updatePaths(entry.path, target);
      refresh();
      await useStore.getState().refreshProject();
    } catch (renameError) {
      useStore.getState().toast(String(renameError), "error");
    }
  };

  const deleteEntry = async (entry: FileEntry) => {
    const confirmed = window.confirm(
      `Delete "${entry.name}"? This cannot be undone.`
    );
    if (!confirmed) return;
    try {
      await api.deletePath(entry.path);
      useStore.getState().handleDeletedPath(entry.path);
      refresh();
      await useStore.getState().refreshProject();
    } catch (deleteError) {
      useStore.getState().toast(String(deleteError), "error");
    }
  };

  const moveEntry = async (source: string, targetDir: string) => {
    if (!workspace) return;
    if (isSubPath(source, targetDir)) return;
    if (pathKey(dirName(source)) === pathKey(targetDir)) return;
    const target = joinPath(targetDir, baseName(source));
    try {
      await api.renamePath(source, target);
      useStore.getState().updatePaths(source, target);
      refresh();
      await useStore.getState().refreshProject();
    } catch (moveError) {
      useStore.getState().toast(String(moveError), "error");
    }
  };

  const openContextMenu = (
    event: React.MouseEvent,
    entry: FileEntry | null
  ) => {
    event.preventDefault();
    setContextMenu({
      x: Math.min(event.clientX, window.innerWidth - 240),
      y: Math.min(event.clientY, window.innerHeight - 360),
      entry,
    });
  };

  if (!workspace) {
    return (
      <div className="empty-panel">
        <p>No folder opened yet.</p>
        <button className="primary-button" onClick={() => void openFolder()}>
          Open Folder
        </button>
      </div>
    );
  }

  const contextDir = contextMenu?.entry
    ? contextMenu.entry.is_dir
      ? contextMenu.entry.path
      : dirName(contextMenu.entry.path)
    : currentFolder ?? workspace;

  const keyboardDir = selectedEntry
    ? selectedEntry.is_dir
      ? selectedEntry.path
      : dirName(selectedEntry.path)
    : currentFolder ?? workspace;

  return (
    <div
      ref={treeRef}
      className={`file-tree ${rootDragOver ? "drop-root" : ""}`}
      tabIndex={0}
      onClick={() => treeRef.current?.focus()}
      onKeyDown={(event) => {
        const mod = event.ctrlKey || event.metaKey;
        if (mod && event.key.toLowerCase() === "c" && selectedEntry) {
          event.preventDefault();
          copyEntry(selectedEntry);
          return;
        }
        if (mod && event.key.toLowerCase() === "v" && fileClipboard.length > 0) {
          event.preventDefault();
          pasteInto(keyboardDir);
          return;
        }
        if (event.key === "F2" && selectedEntry) {
          event.preventDefault();
          void renameEntry(selectedEntry);
          return;
        }
        if (event.key === "Delete" && selectedEntry) {
          event.preventDefault();
          void deleteEntry(selectedEntry);
        }
      }}
      onContextMenu={(event) => {
        event.stopPropagation();
        openContextMenu(event, null);
      }}
      onDragOver={(event) => {
        if (!isFileDrag(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        setRootDragOver(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setRootDragOver(false);
        }
      }}
      onDrop={(event) => {
        event.preventDefault();
        setRootDragOver(false);
        const source = event.dataTransfer.getData("application/x-zen-file");
        draggingExplorerPath = null;
        if (source) void moveEntry(source, workspace);
      }}
    >
      {error && <div className="tree-error">{error}</div>}
      {pendingCreate && pathKey(pendingCreate.dir) === pathKey(workspace) &&
        <InlineCreate key={`${pendingCreate.kind}:${pendingCreate.dir}`} request={pendingCreate} depth={0} done={() => setPendingCreate(null)} />}
      {entries.map((entry) => (
        <TreeNode
          key={entry.path}
          entry={entry}
          depth={0}
          gitMap={gitMap}
          problemMap={problemMap}
          selectedPath={selectedEntry?.path ?? null}
          onSelect={setSelectedEntry}
          onContextMenu={openContextMenu}
          onMove={moveEntry}
          pendingCreate={pendingCreate}
          finishCreate={() => setPendingCreate(null)}
        />
      ))}
      {entries.length === 0 && !error && (
        <div className="tree-empty-root">Folder is empty.</div>
      )}
      {contextMenu && (
        <div
          className="context-menu"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onClick={(event) => event.stopPropagation()}
          onContextMenu={(event) => {
            event.preventDefault();
            event.stopPropagation();
          }}
        >
          <button
            className="menu-item"
            onClick={() => {
              setContextMenu(null);
              void createFileIn(contextDir);
            }}
          >
            <NewFileIcon size={14} /> <span>New File</span>
          </button>
          <button
            className="menu-item"
            onClick={() => {
              setContextMenu(null);
              void createFolderIn(contextDir);
            }}
          >
            <NewFolderIcon size={14} /> <span>New Folder</span>
          </button>
          {contextMenu.entry && (
            <>
              <div className="menu-separator" />
              <button
                className="menu-item"
                onClick={() => {
                  const entry = contextMenu.entry;
                  setContextMenu(null);
                  if (entry) copyEntry(entry);
                }}
              >
                <CopyIcon size={14} /> <span>Copy</span>
              </button>
              <button
                className="menu-item"
                onClick={() => {
                  const entry = contextMenu.entry;
                  setContextMenu(null);
                  if (entry) duplicateEntry(entry);
                }}
              >
                <DuplicateIcon size={14} /> <span>Duplicate</span>
              </button>
              <button
                className="menu-item"
                onClick={() => {
                  const entry = contextMenu.entry;
                  setContextMenu(null);
                  if (entry) void copyPathText(entry);
                }}
              >
                <CopyIcon size={14} /> <span>Copy Path</span>
              </button>
            </>
          )}
          <button
            className="menu-item"
            disabled={fileClipboard.length === 0}
            onClick={() => {
              setContextMenu(null);
              pasteInto(contextDir);
            }}
          >
            <PasteIcon size={14} /> <span>Paste</span>
          </button>
          {contextMenu.entry && (
            <>
              <div className="menu-separator" />
              <button
                className="menu-item"
                onClick={() => {
                  const entry = contextMenu.entry;
                  setContextMenu(null);
                  if (entry) void renameEntry(entry);
                }}
              >
                <PencilIcon size={14} /> <span>Rename</span>
              </button>
              <button
                className="menu-item danger"
                onClick={() => {
                  const entry = contextMenu.entry;
                  setContextMenu(null);
                  if (entry) void deleteEntry(entry);
                }}
              >
                <TrashIcon size={14} /> <span>Delete</span>
              </button>
            </>
          )}
          <div className="menu-separator" />
          <div className="menu-hint">
            {contextMenu.entry
              ? relativePath(workspace, contextMenu.entry.path)
              : baseName(workspace)}
          </div>
        </div>
      )}
    </div>
  );
}
