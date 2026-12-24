import { useEffect, useMemo, useRef, useState } from "react";
import * as api from "../api";
import { on, emit } from "../bus";
import { recordFileOperation, undoFileOperation } from "../fileUndo";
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
        recordFileOperation({ label: `Create ${value}`, undo: async () => {
          await api.deletePath(target);
          useStore.getState().handleDeletedPath(target);
        } });
        await useStore.getState().openFile(target);
      } else {
        if (await api.pathExists(target)) throw new Error("A folder with that name already exists.");
        await api.createDir(target);
        recordFileOperation({ label: `Create ${value}`, undo: async () => {
          await api.deletePath(target);
          useStore.getState().handleDeletedPath(target);
        } });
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
  onPointerStart: (event: React.PointerEvent, entry: FileEntry) => void;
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
  const original = joinPath(dir, name);
  if (!(await api.pathExists(original))) return original;
  const [stem, extension] = splitExtension(name);
  for (let index = 1; index < 1000; index += 1) {
    const suffix = index === 1 ? " copy" : ` copy ${index}`;
    const candidate = joinPath(dir, `${stem}${suffix}${extension}`);
    if (!(await api.pathExists(candidate))) return candidate;
  }
  throw new Error("Could not find an available copy name.");
}

function TreeNode({
  entry,
  depth,
  gitMap,
  problemMap,
  selectedPath,
  onSelect,
  onContextMenu,
  onPointerStart,
  pendingCreate,
  finishCreate,
}: TreeNodeProps) {
  const [expanded, setExpanded] = useState(false);
  const [children, setChildren] = useState<FileEntry[] | null>(null);
  const [loading, setLoading] = useState(false);
  const rowRef = useRef<HTMLDivElement>(null);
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

  useEffect(() => {
    if (entry.is_dir && activeFile && isSubPath(entry.path, activeFile)) {
      setExpanded(true);
    }
    if (isActive) {
      const frame = window.requestAnimationFrame(() => {
        rowRef.current?.scrollIntoView({ block: "nearest" });
      });
      return () => window.cancelAnimationFrame(frame);
    }
  }, [activeFile, entry.path, entry.is_dir, isActive]);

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
      void useStore.getState().openFile(entry.path).then(
        () => rowRef.current?.focus(),
        () => rowRef.current?.focus()
      );
    }
  };

  return (
    <div>
      <div
        ref={rowRef}
        tabIndex={-1}
        role="treeitem"
        aria-level={depth + 1}
        aria-selected={isSelected}
        aria-expanded={entry.is_dir ? expanded : undefined}
        onFocus={() => onSelect(entry)}
        className={`tree-row ${isActive ? "active" : ""} ${
          isSelected ? "selected" : ""
        } ${isRevealed ? "revealed" : ""}`}
        data-explorer-path={entry.path}
        data-explorer-dir={entry.is_dir ? "true" : "false"}
        style={{ paddingLeft: 8 + depth * 12 }}
        onClick={handleClick}
        onPointerDown={(event) => onPointerStart(event, entry)}
        onContextMenu={(event) => {
          event.preventDefault();
          event.stopPropagation();
          onSelect(entry);
          rowRef.current?.focus();
          onContextMenu(event, entry);
        }}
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
                onPointerStart={onPointerStart}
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
  const activeFile = useStore((state) => state.activeFile);
  const currentFolder = useStore((state) => state.currentFolder);
  const treeVersion = useStore((state) => state.treeVersion);
  const git = useStore((state) => state.git);
  const problems = useStore((state) => state.problems);
  const showDiagnostics = useStore((state) => state.config.ui.show_diagnostics);
  const excludes = useStore((state) => state.config.explorer.exclude);
  const [filter, setFilter] = useState("");
  const [filteredPaths, setFilteredPaths] = useState<string[]>([]);
  const [filtering, setFiltering] = useState(false);
  const fileClipboard = useStore((state) => state.fileClipboard);
  const [entries, setEntries] = useState<FileEntry[]>([]);
  const [error, setError] = useState("");
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [selectedEntry, setSelectedEntry] = useState<FileEntry | null>(null);
  const [pendingCreate, setPendingCreate] = useState<PendingCreate | null>(null);
  const treeRef = useRef<HTMLDivElement>(null);
  const dragGhost = useRef<HTMLDivElement | null>(null);
  const pointerDragState = useRef<{
    source: string;
    startX: number;
    startY: number;
    active: boolean;
    targetDir: string | null;
    targetRow: HTMLElement | null;
  } | null>(null);
  const suppressClick = useRef(false);

  useEffect(() => {
    if (workspace && activeFile && isSubPath(workspace, activeFile)) {
      setSelectedEntry({ path: activeFile, name: baseName(activeFile), is_dir: false });
    }
  }, [workspace, activeFile]);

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

  useEffect(() => {
    if (!workspace || !filter.trim()) { setFilteredPaths([]); setFiltering(false); return; }
    let cancelled = false;
    setFiltering(true);
    const timer = window.setTimeout(() => {
      void api.searchFiles(workspace, filter.trim(), excludes, 300).then((paths) => {
        if (!cancelled) setFilteredPaths(paths);
      }).catch((error) => { if (!cancelled) setError(String(error)); })
        .finally(() => { if (!cancelled) setFiltering(false); });
    }, 150);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [workspace, filter, excludes, treeVersion]);


  useEffect(() => on("create-entry", (request: PendingCreate) => { setFilter(""); setPendingCreate(request); }), []);

  useEffect(() => on("undo-file-operation", () => { void undoLastFileOperation(); }), []);

  useEffect(() => {
    if (!workspace) return;
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      useStore.getState().refreshTree();
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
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
    window.setTimeout(() => treeRef.current?.focus(), 0);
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
        recordFileOperation({ label: `Copy ${baseName(source)}`, undo: async () => {
          await api.deletePath(target);
          useStore.getState().handleDeletedPath(target);
        } });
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
    if (/[\\/:*?"<>|]/.test(name.trim()) || [".", ".."].includes(name.trim())) {
      useStore.getState().toast("Enter a valid name without path separators.", "error"); return;
    }
    const target = joinPath(dirName(entry.path), name.trim());
    try {
      await api.renamePath(entry.path, target);
      recordFileOperation({
        label: `Rename ${entry.name}`,
        undo: async () => {
          await api.renamePath(target, entry.path);
          useStore.getState().updatePaths(target, entry.path);
        },
      });
      useStore.getState().updatePaths(entry.path, target);
      refresh();
      await useStore.getState().refreshProject();
    } catch (renameError) {
      useStore.getState().toast(String(renameError), "error");
    }
  };

  const deleteEntry = async (entry: FileEntry) => {
    const confirmed = window.confirm(
      `Delete "${entry.name}"? You can restore it with Ctrl+Z.`
    );
    if (!confirmed) return;
    try {
      const stashed = await api.stashPath(entry.path);
      recordFileOperation({
        label: `Delete ${entry.name}`,
        undo: async () => {
          await api.restoreStashedPath(stashed, entry.path);
        },
      });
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
      recordFileOperation({
        label: `Move ${baseName(source)}`,
        undo: async () => {
          await api.renamePath(target, source);
          useStore.getState().updatePaths(target, source);
        },
      });
      useStore.getState().updatePaths(source, target);
      refresh();
      await useStore.getState().refreshProject();
    } catch (moveError) {
      useStore.getState().toast(String(moveError), "error");
    }
  };

  const undoLastFileOperation = async () => {
    try {
      const label = await undoFileOperation();
      if (!label) return;
      refresh();
      await useStore.getState().refreshProject();
      useStore.getState().toast(`Undone: ${label}`, "success");
    } catch (error) {
      useStore.getState().toast(`Undo failed: ${error}`, "error");
    }
  };

  const startPointerDrag = (event: React.PointerEvent, entry: FileEntry) => {
    if (event.button !== 0 || !event.isPrimary) return;
    pointerDragState.current = {
      source: entry.path,
      startX: event.clientX,
      startY: event.clientY,
      active: false,
      targetDir: null,
      targetRow: null,
    };
    const ghost = document.createElement("div");
    ghost.className = "tree-drag-ghost";
    ghost.textContent = `${entry.is_dir ? "📁" : "📄"} ${entry.name}`;
    ghost.style.left = `${event.clientX + 14}px`;
    ghost.style.top = `${event.clientY + 16}px`;
    ghost.hidden = true;
    document.body.appendChild(ghost);
    dragGhost.current = ghost;
  };

  useEffect(() => {
    const clearDrag = () => {
      pointerDragState.current?.targetRow?.classList.remove("drop-target");
      treeRef.current?.classList.remove("drop-root");
      pointerDragState.current = null;
      dragGhost.current?.remove();
      dragGhost.current = null;
    };
    const pointerMove = (event: PointerEvent) => {
      const drag = pointerDragState.current;
      if (!drag) return;
      if (!drag.active) {
        if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 5) return;
        drag.active = true;
      }
      event.preventDefault();
      if (dragGhost.current) {
        dragGhost.current.hidden = false;
        dragGhost.current.style.left = `${event.clientX + 14}px`;
        dragGhost.current.style.top = `${event.clientY + 16}px`;
      }
      const hit = document.elementFromPoint(event.clientX, event.clientY);
      const insideTree = hit && treeRef.current?.contains(hit);
      const row = insideTree && hit instanceof Element
        ? hit.closest<HTMLElement>(".tree-row[data-explorer-path]")
        : null;
      const path = row?.dataset.explorerPath;
      const targetDir = path
        ? row?.dataset.explorerDir === "true" ? path : dirName(path)
        : insideTree ? workspace : null;
      if (drag.targetRow !== row) {
        drag.targetRow?.classList.remove("drop-target");
        drag.targetRow = row?.dataset.explorerDir === "true" ? row : null;
        drag.targetRow?.classList.add("drop-target");
      }
      drag.targetDir = targetDir ?? null;
      treeRef.current?.classList.toggle("drop-root", !!insideTree && !row);
    };
    const pointerUp = (event: PointerEvent) => {
      const drag = pointerDragState.current;
      if (!drag) return;
      if (drag.active) {
        pointerMove(event);
        const targetDir = drag.targetDir;
        suppressClick.current = true;
        window.setTimeout(() => { suppressClick.current = false; }, 0);
        clearDrag();
        if (targetDir) void moveEntry(drag.source, targetDir);
      } else {
        clearDrag();
      }
    };
    document.addEventListener("pointermove", pointerMove);
    document.addEventListener("pointerup", pointerUp);
    document.addEventListener("pointercancel", clearDrag);
    return () => {
      document.removeEventListener("pointermove", pointerMove);
      document.removeEventListener("pointerup", pointerUp);
      document.removeEventListener("pointercancel", clearDrag);
      clearDrag();
    };
  });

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
      className="file-tree"
      role="tree"
      aria-label="Project explorer"
      tabIndex={0}
      onClickCapture={(event) => {
        if (suppressClick.current) {
          event.preventDefault();
          event.stopPropagation();
          suppressClick.current = false;
        }
      }}
      onClick={(event) => { if (event.target === event.currentTarget) treeRef.current?.focus(); }}
      onKeyDown={(event) => {
        if ((event.target as HTMLElement).closest("input, textarea, select, button, .context-menu")) return;
        const rows = Array.from(treeRef.current?.querySelectorAll<HTMLElement>('[role="treeitem"]') ?? []);
        const current = (event.target as HTMLElement).closest<HTMLElement>('[role="treeitem"]');
        const index = current ? rows.indexOf(current) : -1;
        if (["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "Home", "End", "Enter", " "].includes(event.key)) {
          event.preventDefault(); event.stopPropagation();
          let target: HTMLElement | undefined;
          if (event.key === "ArrowDown") target = rows[Math.min(index + 1, rows.length - 1)];
          if (event.key === "ArrowUp") target = rows[Math.max(index - 1, 0)];
          if (event.key === "Home") target = rows[0];
          if (event.key === "End") target = rows[rows.length - 1];
          if (event.key === "Enter") current?.click();
          if (event.key === "ArrowRight" && current) {
            if (current.getAttribute("aria-expanded") === "false") current.click();
            else if (current.getAttribute("aria-expanded") === "true") target = rows[index + 1];
          }
          if (event.key === "ArrowLeft" && current) {
            if (current.getAttribute("aria-expanded") === "true") current.click();
            else target = rows.slice(0, index).reverse().find((row) => Number(row.getAttribute("aria-level")) < Number(current.getAttribute("aria-level")));
          }
          target?.focus(); target?.scrollIntoView({ block: "nearest" });
          return;
        }
        const mod = event.ctrlKey || event.metaKey;
        if (mod && event.key.toLowerCase() === "z" && !event.shiftKey) {
          event.preventDefault();
          void undoLastFileOperation();
          return;
        }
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
    >
      <div className="explorer-tools" role="none">
        <div className="explorer-actions">
          <button className="icon-button small" title="New file" onClick={() => void createFileIn(keyboardDir)}><NewFileIcon size={14} /></button>
          <button className="icon-button small" title="New folder" onClick={() => void createFolderIn(keyboardDir)}><NewFolderIcon size={14} /></button>
        </div>
        <input className="explorer-filter" aria-label="Filter project files" placeholder="Filter files…" value={filter} onChange={(event) => setFilter(event.target.value)} onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Escape") setFilter("");
          if (event.key === "ArrowDown") { event.preventDefault(); treeRef.current?.querySelector<HTMLElement>('[role="treeitem"]')?.focus(); }
        }} />
      </div>
      {error && <div className="tree-error">{error}</div>}
      {filter.trim() && <div className="explorer-filter-results">
        <div className="tree-empty">{filtering ? "Searching…" : String(filteredPaths.length) + " matches (maximum 300)"}</div>
        {filteredPaths.map((path) => <div key={path} className="tree-row explorer-filter-row" role="treeitem" aria-level={1} tabIndex={-1} title={path}
          onFocus={() => setSelectedEntry({ path, name: baseName(path), is_dir: false })}
          onClick={() => void useStore.getState().openFile(path)}>
          <FileIcon name={baseName(path)} size={14} /><span>{baseName(path)}<small>{relativePath(workspace, path)}</small></span>
        </div>)}
      </div>}
      {pendingCreate && pathKey(pendingCreate.dir) === pathKey(workspace) &&
        <InlineCreate key={`${pendingCreate.kind}:${pendingCreate.dir}`} request={pendingCreate} depth={0} done={() => setPendingCreate(null)} />}
      {!filter.trim() && entries.map((entry) => (
        <TreeNode
          key={entry.path}
          entry={entry}
          depth={0}
          gitMap={gitMap}
          problemMap={problemMap}
          selectedPath={selectedEntry?.path ?? null}
          onSelect={setSelectedEntry}
          onContextMenu={openContextMenu}
          onPointerStart={startPointerDrag}
          pendingCreate={pendingCreate}
          finishCreate={() => setPendingCreate(null)}
        />
      ))}
      {!filter.trim() && entries.length === 0 && !error && (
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
          <button className="menu-item" onClick={() => { setContextMenu(null); void undoLastFileOperation(); }}>
            Undo File Operation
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
          <button className="menu-item" onClick={() => { setContextMenu(null); emit("terminal-open", contextDir); }}>Open terminal here</button>
          <button className="menu-item" onClick={() => { setContextMenu(null); void api.revealPath(contextMenu.entry?.path ?? workspace).catch((error) => useStore.getState().toast(String(error), "error")); }}>Reveal in system explorer</button>
          {contextMenu.entry && <button className="menu-item" onClick={() => { void navigator.clipboard.writeText(relativePath(workspace, contextMenu.entry!.path)); setContextMenu(null); }}>Copy relative path</button>}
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
