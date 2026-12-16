import { useEffect, useRef, useState } from "react";
import * as monaco from "monaco-editor";
import { initVimMode, type VimMode } from "monaco-vim";
import { useStore } from "../store";
import { getModel, getModelPath, viewStates } from "../editor/models";
import { setActiveEditor } from "../editor/editorService";
import { lspManager } from "../lsp/LspManager";
import { baseName, pathKey, relativePath } from "../utils/path";
import { runAction } from "../actions";
import { CloseIcon, FileIcon, PlusIcon } from "./Icons";
import { ImagePreview } from "./ImagePreview";
import { Welcome } from "./Welcome";
import { Breadcrumbs } from "./Breadcrumbs";

export function EditorArea() {
  const openFiles = useStore((state) => state.openFiles);
  const activeFile = useStore((state) => state.activeFile);
  const activeImage = activeFile !== null && /\.(png|jpe?g|gif|webp|bmp|ico|svg|avif)$/i.test(activeFile);
  const workspace = useStore((state) => state.workspace);
  const editorConfig = useStore((state) => state.config.editor);
  const showDiagnostics = useStore((state) => state.config.ui.show_diagnostics);
  const editorZoom = useStore((state) => state.editorZoom);
  const animationsEnabled = useStore(
    (state) => state.config.ui.animations_enabled
  );
  const breakpoints = useStore((state) => state.breakpoints);
  const debugActive = useStore((state) => state.debugActive);
  const debugPaused = useStore((state) => state.debugPaused);
  const debugFrames = useStore((state) => state.debugFrames);
  const debugSelectedFrame = useStore((state) => state.debugSelectedFrame);
  const pendingReveal = useStore((state) => state.pendingReveal);
  const lspStatus = useStore((state) => state.lspStatus);

  const containerRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const vimRef = useRef<VimMode | null>(null);
  const vimStatusRef = useRef<HTMLDivElement>(null);
  const breakpointDecorations = useRef<monaco.editor.IEditorDecorationsCollection | null>(null);
  const debugDecorations = useRef<monaco.editor.IEditorDecorationsCollection | null>(null);
  const previousPath = useRef<string | null>(null);
  const outlineTimer = useRef<number | null>(null);
  const autoSaveTimer = useRef<number | null>(null);
  const cursorFrame = useRef<number | null>(null);
  const cursorPosition = useRef<{ line: number; column: number } | null>(null);
  const [tabMenu, setTabMenu] = useState<{
    x: number;
    y: number;
    path: string;
  } | null>(null);
  const [tabDrag, setTabDrag] = useState<{
    source: string;
    target: string;
    position: "before" | "after";
  } | null>(null);
  const tabDragSource = useRef<string | null>(null);
  const tabsRef = useRef<HTMLDivElement>(null);

  const scheduleOutline = (path: string | null) => {
    if (outlineTimer.current) window.clearTimeout(outlineTimer.current);
    if (!path) {
      useStore.getState().setOutline([]);
      return;
    }
    outlineTimer.current = window.setTimeout(() => {
      outlineTimer.current = null;
      const state = useStore.getState();
      if (!state.activeFile || pathKey(state.activeFile) !== pathKey(path)) return;
      void lspManager.documentSymbols(path).then((symbols) => {
        const current = useStore.getState().activeFile;
        if (current && pathKey(current) === pathKey(path)) {
          useStore.getState().setOutline(symbols);
        }
      });
    }, 900);
  };

  useEffect(() => {
    if (!containerRef.current) return;
    const config = useStore.getState().config.editor;
    const editor = monaco.editor.create(containerRef.current, {
      model: null,
      renderValidationDecorations: useStore.getState().config.ui.show_diagnostics ? "on" : "off",
      theme: "zen-dark",
      automaticLayout: true,
      fontSize: Math.max(
        8,
        Math.min(40, config.font_size + useStore.getState().editorZoom)
      ),
      fontFamily: `"${config.font_family.replace(/"/g, "")}", "Cascadia Code", Consolas, monospace`,
      // Font ligature shaping forces a full repaint of visible lines on scroll.
      fontLigatures: false,
      tabSize: config.tab_size,
      insertSpaces: true,
      wordWrap: config.word_wrap ? "on" : "off",
      minimap: {
        enabled: config.minimap,
        renderCharacters: false,
        maxColumn: 100,
        showSlider: "mouseover",
      },
      lineNumbers: config.line_numbers ? "on" : "off",
      glyphMargin: true,
      folding: true,
      renderWhitespace: "selection",
      renderLineHighlightOnlyWhenFocus: true,
      scrollBeyondLastLine: false,
      smoothScrolling: config.smooth_scrolling,
      mouseWheelScrollSensitivity: 1,
      fastScrollSensitivity: 3,
      cursorBlinking: animationsEnabled ? "blink" : "solid",
      cursorSmoothCaretAnimation: "off",
      selectionHighlight: false,
      occurrencesHighlight: "off",
      matchBrackets: "near",
      hideCursorInOverviewRuler: true,
      bracketPairColorization: { enabled: true },
      guides: { bracketPairs: true, indentation: true },
      padding: { top: 8 },
      fixedOverflowWidgets: true,
      mouseWheelZoom: true,
      stickyScroll: { enabled: false },
      scrollbar: {
        verticalScrollbarSize: 10,
        horizontalScrollbarSize: 10,
        useShadows: false,
      },
    });

    editorRef.current = editor;
    breakpointDecorations.current = editor.createDecorationsCollection([]);
    debugDecorations.current = editor.createDecorationsCollection([]);
    setActiveEditor(editor);

    editor.onDidChangeModelContent(() => {
      const model = editor.getModel();
      const path = getModelPath(model);
      if (!path) return;
      useStore.getState().markDirty(path);
      lspManager.didChange(path);
      scheduleOutline(path);
      if (useStore.getState().config.editor.auto_save) {
        if (autoSaveTimer.current !== null) {
          window.clearTimeout(autoSaveTimer.current);
        }
        autoSaveTimer.current = window.setTimeout(() => {
          autoSaveTimer.current = null;
          const state = useStore.getState();
          if (state.config.editor.auto_save) {
            void state.saveFile(path);
          }
        }, 900);
      }
    });

    editor.onDidChangeCursorPosition((event) => {
      cursorPosition.current = {
        line: event.position.lineNumber,
        column: event.position.column,
      };
      if (cursorFrame.current !== null) return;
      cursorFrame.current = window.requestAnimationFrame(() => {
        cursorFrame.current = null;
        const position = cursorPosition.current;
        if (position) {
          useStore.getState().setCursor(position.line, position.column);
        }
      });
    });

    editor.onMouseDown((event) => {
      if (
        event.target.type === monaco.editor.MouseTargetType.GUTTER_GLYPH_MARGIN ||
        event.target.type === monaco.editor.MouseTargetType.GUTTER_LINE_NUMBERS
      ) {
        const line = event.target.position?.lineNumber;
        const path = getModelPath(editor.getModel());
        if (line && path) {
          useStore.getState().toggleBreakpoint(path, line);
        }
      }
    });

    const ctrl = monaco.KeyMod.CtrlCmd;
    editor.addCommand(ctrl | monaco.KeyCode.KeyS, () => {
      void useStore.getState().saveActive();
    });
    editor.addCommand(ctrl | monaco.KeyMod.Shift | monaco.KeyCode.KeyS, () => {
      void useStore.getState().saveAll();
    });
    editor.addCommand(ctrl | monaco.KeyCode.KeyW, () => {
      void useStore.getState().closeActive();
    });
    editor.addCommand(ctrl | monaco.KeyCode.KeyP, () => {
      useStore.getState().setQuickOpenOpen(true);
    });
    editor.addCommand(ctrl | monaco.KeyMod.Shift | monaco.KeyCode.KeyM, () => {
      useStore.getState().setBottomTab("problems");
    });
    editor.addCommand(ctrl | monaco.KeyMod.Shift | monaco.KeyCode.KeyF, () => {
      useStore.getState().setSidebarView("search");
    });
    editor.addCommand(ctrl | monaco.KeyMod.Shift | monaco.KeyCode.KeyB, () => {
      void runAction("build");
    });
    editor.addCommand(monaco.KeyCode.F5, () => {
      void runAction("debug");
    });
    editor.addCommand(ctrl | monaco.KeyCode.Backquote, () => {
      useStore.getState().toggleBottom("terminal");
    });

    return () => {
      if (outlineTimer.current) window.clearTimeout(outlineTimer.current);
      if (autoSaveTimer.current !== null) {
        window.clearTimeout(autoSaveTimer.current);
      }
      if (cursorFrame.current !== null) {
        window.cancelAnimationFrame(cursorFrame.current);
        cursorFrame.current = null;
      }
      vimRef.current?.dispose();
      vimRef.current = null;
      setActiveEditor(null);
      editor.dispose();
      editorRef.current = null;
    };
  }, []);

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const previous = previousPath.current;
    if (previous && previous !== activeFile) {
      viewStates.set(pathKey(previous), editor.saveViewState());
    }
    if (!activeFile) {
      editor.setModel(null);
      previousPath.current = null;
      useStore.getState().setOutline([]);
      return;
    }
    const model = getModel(activeFile);
    if (!model) {
      editor.setModel(null);
      previousPath.current = null;
      useStore.getState().setOutline([]);
      return;
    }
    if (editor.getModel() !== model) {
      editor.setModel(model);
      useStore.getState().setOutline([]);
      const state = viewStates.get(pathKey(activeFile));
      if (state) editor.restoreViewState(state);
    }
    editor.focus();
    previousPath.current = activeFile;
    scheduleOutline(activeFile);
  }, [activeFile]);

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    editor.updateOptions({
      renderValidationDecorations: showDiagnostics ? "on" : "off",
      fontSize: Math.max(8, Math.min(40, editorConfig.font_size + editorZoom)),
      fontFamily: `"${editorConfig.font_family.replace(/"/g, "")}", "Cascadia Code", Consolas, monospace`,
      fontLigatures: false,
      tabSize: editorConfig.tab_size,
      wordWrap: editorConfig.word_wrap ? "on" : "off",
      minimap: {
        enabled: editorConfig.minimap,
        renderCharacters: false,
        maxColumn: 100,
        showSlider: "mouseover",
      },
      lineNumbers: editorConfig.line_numbers ? "on" : "off",
      renderLineHighlightOnlyWhenFocus: true,
      smoothScrolling: editorConfig.smooth_scrolling,
      mouseWheelScrollSensitivity: 1,
      fastScrollSensitivity: 3,
      cursorBlinking: animationsEnabled ? "blink" : "solid",
      cursorSmoothCaretAnimation: "off",
      selectionHighlight: false,
      occurrencesHighlight: "off",
      matchBrackets: "near",
      hideCursorInOverviewRuler: true,
      scrollbar: {
        verticalScrollbarSize: 10,
        horizontalScrollbarSize: 10,
        useShadows: false,
      },
    });
  }, [editorConfig, animationsEnabled, editorZoom, showDiagnostics]);

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    if (editorConfig.vim_mode) {
      if (!vimRef.current) {
        vimRef.current = initVimMode(editor, vimStatusRef.current);
      }
    } else if (vimRef.current) {
      vimRef.current.dispose();
      vimRef.current = null;
    }
  }, [editorConfig.vim_mode]);

  useEffect(() => {
    if (!activeFile) return;
    const file = openFiles.find(
      (item) => pathKey(item.path) === pathKey(activeFile)
    );
    if (file && lspStatus[file.language] === "ready") {
      scheduleOutline(activeFile);
    }
  }, [lspStatus, activeFile, openFiles]);

  useEffect(() => {
    const collection = breakpointDecorations.current;
    if (!collection || !activeFile) {
      collection?.clear();
      return;
    }
    const key = pathKey(activeFile);
    const decorations = breakpoints
      .filter((breakpoint) => pathKey(breakpoint.path) === key)
      .map((breakpoint) => ({
        range: new monaco.Range(breakpoint.line, 1, breakpoint.line, 1),
        options: {
          isWholeLine: true,
          glyphMarginClassName: "breakpoint-glyph",
          linesDecorationsClassName: "breakpoint-lines",
          stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
        },
      }));
    collection.set(decorations);
  }, [breakpoints, activeFile]);

  useEffect(() => {
    const collection = debugDecorations.current;
    if (!collection || !activeFile || !debugActive || !debugPaused) {
      collection?.clear();
      return;
    }
    const frame = debugFrames.find(
      (item) => item.id === debugSelectedFrame
    ) ?? debugFrames[0];
    if (!frame || !frame.file || !frame.line) {
      collection.clear();
      return;
    }
    if (pathKey(frame.file) !== pathKey(activeFile)) {
      collection.clear();
      return;
    }
    collection.set([
      {
        range: new monaco.Range(frame.line, 1, frame.line, 1),
        options: {
          isWholeLine: true,
          className: "debug-current-line",
          glyphMarginClassName: "debug-current-arrow",
        },
      },
    ]);
  }, [debugActive, debugPaused, debugFrames, debugSelectedFrame, activeFile]);

  useEffect(() => {
    if (!pendingReveal || !activeFile) return;
    if (pathKey(pendingReveal.path) !== pathKey(activeFile)) return;
    const editor = editorRef.current;
    if (!editor) return;
    const line = Math.max(1, pendingReveal.line);
    const column = Math.max(1, pendingReveal.column);
    editor.revealLineInCenter(line, monaco.editor.ScrollType.Smooth);
    editor.setPosition({ lineNumber: line, column });
    editor.focus();
    useStore.getState().clearPendingReveal();
  }, [pendingReveal, activeFile]);

  useEffect(() => {
    if (!tabMenu) return;
    const close = (event: Event) => {
      if (
        event.type === "mousedown" &&
        (event.target as HTMLElement | null)?.closest(".context-menu")
      ) {
        return;
      }
      setTabMenu(null);
    };
    window.addEventListener("mousedown", close);
    window.addEventListener("blur", close);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("blur", close);
    };
  }, [tabMenu]);

  const closeTabMenu = () => setTabMenu(null);

  const closeOtherTabs = async (path: string) => {
    closeTabMenu();
    const files = useStore
      .getState()
      .openFiles.filter((file) => pathKey(file.path) !== pathKey(path));
    for (const file of files) {
      await useStore.getState().closeFile(file.path);
    }
  };

  const closeAllTabs = async () => {
    closeTabMenu();
    const files = [...useStore.getState().openFiles];
    for (const file of files) {
      await useStore.getState().closeFile(file.path);
    }
  };

  const copyTabPath = async (path: string, relative: boolean) => {
    closeTabMenu();
    const text = relative && workspace ? relativePath(workspace, path) : path;
    try {
      await navigator.clipboard.writeText(text);
      useStore.getState().toast("Path copied.", "success");
    } catch {
      useStore.getState().toast("Clipboard is unavailable.", "error");
    }
  };

  return (
    <div className="editor-area">
      <div className="tabbar">
        <button className="tab-scroll-button" title="Scroll tabs left" onClick={() => tabsRef.current?.scrollBy({ left: -220, behavior: "smooth" })}>‹</button>
        <div className="tabs" ref={tabsRef} onWheel={(event) => { if (tabsRef.current) tabsRef.current.scrollLeft += event.deltaY; }}>
          {openFiles.map((file) => (
            <div
              key={file.path}
              className={`tab ${
                activeFile && pathKey(activeFile) === pathKey(file.path)
                  ? "active"
                  : ""
              } ${
                tabDrag?.source === file.path ? "dragging" : ""
              } ${
                tabDrag &&
                tabDrag.source !== file.path &&
                tabDrag.target === file.path
                  ? `drop-${tabDrag.position}`
                  : ""
              }`}
              title={file.path}
              draggable
              onDragStart={(event) => {
                tabDragSource.current = file.path;
                event.dataTransfer.setData(
                  "application/x-zen-tab",
                  file.path
                );
                event.dataTransfer.effectAllowed = "move";
                setTabDrag({
                  source: file.path,
                  target: file.path,
                  position: "before",
                });
              }}
              onDragOver={(event) => {
                const source = tabDragSource.current;
                if (!source) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
                const rect = event.currentTarget.getBoundingClientRect();
                const position: "before" | "after" =
                  event.clientX < rect.left + rect.width / 2
                    ? "before"
                    : "after";
                if (
                  !tabDrag ||
                  tabDrag.target !== file.path ||
                  tabDrag.position !== position
                ) {
                  setTabDrag({ source, target: file.path, position });
                }
              }}
              onDrop={(event) => {
                event.preventDefault();
                const source =
                  event.dataTransfer.getData("application/x-zen-tab") ||
                  tabDragSource.current;
                if (source) {
                  useStore
                    .getState()
                    .moveOpenFile(
                      source,
                      file.path,
                      event.clientX < event.currentTarget.getBoundingClientRect().left + event.currentTarget.getBoundingClientRect().width / 2 ? "before" : "after"
                    );
                }
                tabDragSource.current = null;
                setTabDrag(null);
              }}
              onDragEnd={() => {
                tabDragSource.current = null;
                setTabDrag(null);
              }}
              onClick={() => useStore.getState().setActiveFile(file.path)}
              onContextMenu={(event) => {
                event.preventDefault();
                event.stopPropagation();
                useStore.getState().setActiveFile(file.path);
                setTabMenu({
                  x: Math.min(event.clientX, window.innerWidth - 240),
                  y: Math.min(event.clientY, window.innerHeight - 300),
                  path: file.path,
                });
              }}
              onAuxClick={(event) => {
                if (event.button === 1) {
                  void useStore.getState().closeFile(file.path);
                }
              }}
            >
              <span className="tab-icon">
                <FileIcon name={file.path} size={12} />
              </span>
              <span className="tab-name">{baseName(file.path)}</span>
              {file.dirty && <span className="tab-dirty" />}
              <button
                className="tab-close"
                title="Close"
                onClick={(event) => {
                  event.stopPropagation();
                  void useStore.getState().closeFile(file.path);
                }}
              >
                <CloseIcon size={11} />
              </button>
            </div>
          ))}
        </div>
        <button className="tab-scroll-button" title="Scroll tabs right" onClick={() => tabsRef.current?.scrollBy({ left: 220, behavior: "smooth" })}>›</button>
        <button
          className="icon-button small tab-quick-open"
          title="Quick Open (Ctrl+P)"
          onClick={() => useStore.getState().setQuickOpenOpen(true)}
        >
          <PlusIcon size={13} />
        </button>
      </div>
      {tabMenu && (
        <div
          className="context-menu tab-context-menu"
          style={{ left: tabMenu.x, top: tabMenu.y }}
          onMouseDown={(event) => event.stopPropagation()}
          onContextMenu={(event) => {
            event.preventDefault();
            event.stopPropagation();
          }}
        >
          <button
            className="menu-item"
            onClick={() => {
              const path = tabMenu.path;
              closeTabMenu();
              void useStore.getState().saveFile(path);
            }}
          >
            <span>Save</span>
          </button>
          <button
            className="menu-item"
            onClick={() => {
              const path = tabMenu.path;
              closeTabMenu();
              void useStore.getState().closeFile(path);
            }}
          >
            <span>Close</span>
          </button>
          <button
            className="menu-item"
            onClick={() => void closeOtherTabs(tabMenu.path)}
          >
            <span>Close Others</span>
          </button>
          <button className="menu-item" onClick={() => void closeAllTabs()}>
            <span>Close All</span>
          </button>
          <div className="menu-separator" />
          <button
            className="menu-item"
            onClick={() => void copyTabPath(tabMenu.path, false)}
          >
            <span>Copy Path</span>
          </button>
          <button
            className="menu-item"
            onClick={() => void copyTabPath(tabMenu.path, true)}
          >
            <span>Copy Relative Path</span>
          </button>
          <button
            className="menu-item"
            onClick={() => {
              const path = tabMenu.path;
              closeTabMenu();
              useStore.getState().revealInExplorer(path);
            }}
          >
            <span>Reveal in Explorer</span>
          </button>
        </div>
      )}
      <Breadcrumbs />
      <div className="editor-body">
        <div
          ref={containerRef}
          className={`monaco-host ${activeFile && !activeImage ? "" : "hidden"}`}
        />
        {activeImage && activeFile && <ImagePreview path={activeFile} />}
        {!activeFile && <Welcome />}
      </div>
      <div
        className="vim-status"
        ref={vimStatusRef}
        style={{ display: editorConfig.vim_mode ? "block" : "none" }}
      />
    </div>
  );
}
