import { useEffect, useRef, useState } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import * as api from "../api";
import { on } from "../bus";
import { useStore } from "../store";
import { baseName } from "../utils/path";
import type { ThemeConfig } from "../types";
import { CloseIcon, PlusIcon, TerminalIcon } from "./Icons";

interface SessionMeta {
  id: number;
  title: string;
  cwd: string;
  dead: boolean;
  shell: string;
}

interface TerminalSession {
  term: Terminal;
  fit: FitAddon;
  host: HTMLDivElement;
}

const terminalMap = new Map<number, TerminalSession>();
const outputHandlers = new Map<number, (data: Uint8Array) => void>();
const pendingOutput = new Map<number, Uint8Array[]>();
const exitHandlers = new Map<number, () => void>();
let listenersReady = false;
let listenersPromise: Promise<void> | null = null;
let nextId = 1;

function terminalTheme(theme: ThemeConfig) {
  return {
    background: theme.terminal,
    foreground: theme.text,
    cursor: theme.text,
    cursorAccent: theme.terminal,
    selectionBackground: theme.text_selection,
    black: theme.terminal,
    brightBlack: theme.syntax.comment,
    red: theme.syntax.keyword,
    brightRed: theme.syntax.keyword,
    green: theme.syntax.string,
    brightGreen: theme.success,
    yellow: theme.syntax.number,
    brightYellow: theme.warning,
    blue: theme.syntax.function,
    brightBlue: theme.syntax.function,
    magenta: theme.accent,
    brightMagenta: theme.accent,
    cyan: theme.syntax.function,
    brightCyan: theme.syntax.function,
    white: theme.text,
    brightWhite: theme.text,
  };
}

function decodeBase64(data: string): Uint8Array {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function ensureListeners(): Promise<void> {
  if (listenersReady) return Promise.resolve();
  if (listenersPromise) return listenersPromise;
  listenersPromise = (async () => {
    await api.onEvent<{ id: number; data: string }>("pty-output", (payload) => {
      const bytes = decodeBase64(payload.data);
      const handler = outputHandlers.get(payload.id);
      if (handler) {
        handler(bytes);
        return;
      }
      const pending = pendingOutput.get(payload.id) ?? [];
      if (pending.length < 400) {
        pending.push(bytes);
        pendingOutput.set(payload.id, pending);
      }
    });
    await api.onEvent<{ id: number }>("pty-exit", (payload) => {
      const session = terminalMap.get(payload.id);
      session?.term.write("\r\n\x1b[90m[Process exited]\x1b[0m\r\n");
      exitHandlers.get(payload.id)?.();
    });
    listenersReady = true;
  })();
  return listenersPromise;
}

function registerOutput(id: number, handler: (data: Uint8Array) => void): void {
  outputHandlers.set(id, handler);
  const pending = pendingOutput.get(id);
  if (pending) {
    pendingOutput.delete(id);
    for (const chunk of pending) handler(chunk);
  }
}

export function TerminalPanel() {
  const bottomVisible = useStore((state) => state.bottomVisible);
  const bottomTab = useStore((state) => state.bottomTab);
  const terminalConfig = useStore((state) => state.config.terminal);
  const theme = useStore((state) => state.config.theme);
  const animationsEnabled = useStore(
    (state) => state.config.ui.animations_enabled
  );
  const [shells, setShells] = useState<{ label: string; command: string }[]>([]);
  const [selectedShell, setSelectedShell] = useState(terminalConfig.shell);
  const [find, setFind] = useState("");
  const findRow = useRef(-1);
  const [sessions, setSessions] = useState<SessionMeta[]>([]);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
  const hostsRef = useRef<HTMLDivElement>(null);
  const activeIdRef = useRef<number | null>(null);
  const counterRef = useRef(1);
  const startedRef = useRef(false);

  useEffect(() => {
    activeIdRef.current = activeId;
  }, [activeId]);

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    window.addEventListener("mousedown", close);
    window.addEventListener("blur", close);
    return () => { window.removeEventListener("mousedown", close); window.removeEventListener("blur", close); };
  }, [contextMenu]);

  const activeTerm = () => activeIdRef.current === null ? null : terminalMap.get(activeIdRef.current)?.term ?? null;
  const copySelection = () => {
    const term = activeTerm();
    if (term?.hasSelection()) void navigator.clipboard.writeText(term.getSelection());
    setContextMenu(null);
  };
  const pasteClipboard = () => {
    const id = activeIdRef.current;
    if (id !== null) void navigator.clipboard.readText().then((value) => { terminalMap.get(id)?.term.paste(value); }).catch((error) => useStore.getState().toast(String(error), "error"));
    setContextMenu(null);
  };

  const activate = (id: number) => {
    setActiveId(id);
    activeIdRef.current = id;
    for (const [sessionId, session] of terminalMap) {
      session.host.style.display = sessionId === id ? "block" : "none";
    }
    window.requestAnimationFrame(() => {
      const session = terminalMap.get(id);
      if (!session || session.host.clientWidth === 0) return;
      try {
        session.fit.fit();
      } catch {
        // ignore fit errors while hidden
      }
      session.term.focus();
    });
  };

  const spawnTerminal = async (shellOverride?: string, cwdOverride?: string) => {
    if (!hostsRef.current) return;
    await ensureListeners();
    const id = nextId++;
    const title = `Terminal ${counterRef.current++}`;
    const state = useStore.getState();
    const cwd = cwdOverride ?? state.currentFolder ?? state.workspace ?? state.home ?? "";
    const shell = shellOverride ?? selectedShell;
    const term = new Terminal({
      fontFamily: `"${terminalConfig.font_family.replace(/"/g, "")}", "Cascadia Code", Consolas, monospace`,
      fontSize: terminalConfig.font_size,
      fontWeight: "500",
      fontWeightBold: "700",
      lineHeight: 1.15,
      minimumContrastRatio: 4.5,
      scrollback: terminalConfig.scrollback,
      cursorBlink: animationsEnabled,
      cursorStyle: "block",
      cursorInactiveStyle: "outline",
      cursorWidth: 2,
      screenReaderMode: true,
      allowProposedApi: true,
      theme: terminalTheme(theme),
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    const host = document.createElement("div");
    host.className = "terminal-host";
    host.style.display = "block";
    hostsRef.current.appendChild(host);
    term.open(host);

    const session: TerminalSession = { term, fit, host };
    terminalMap.set(id, session);
    setSessions((previous) => [
      ...previous,
      { id, title, cwd, dead: false, shell },
    ]);
    registerOutput(id, (data) => term.write(data));
    exitHandlers.set(id, () => {
      setSessions((previous) =>
        previous.map((item) =>
          item.id === id ? { ...item, dead: true } : item
        )
      );
    });

    term.onTitleChange((title) => {
      setSessions((previous) => previous.map((item) => item.id === id ? { ...item, title: title.slice(0, 120) || item.title } : item));
    });
    term.onData((data) => {
      void api.ptyWrite(id, data).catch((error) => {
        term.write(`\r\n\x1b[31m${String(error)}\x1b[0m\r\n`);
      });
    });
    term.onResize(({ cols, rows }) => {
      void api.ptyResize(id, cols, rows).catch(() => undefined);
    });

    term.attachCustomKeyEventHandler((event) => {
      if (event.type === "keydown" && (event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === "v") {
        void navigator.clipboard.readText().then((value) => term.paste(value)).catch((error) => useStore.getState().toast(String(error), "error"));
        return false;
      }
      if (event.type === "keydown" && (event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === "c") {
        if (term.hasSelection()) void navigator.clipboard.writeText(term.getSelection());
        return false;
      }
      if (event.type === "keydown" && event.ctrlKey && event.key.toLowerCase() === "c" && term.hasSelection()) {
        void navigator.clipboard.writeText(term.getSelection());
        return false;
      }
      return true;
    });
    await document.fonts.ready;
    try { fit.fit(); } catch { /* Panel may have been hidden while the font loaded. */ }
    if (!terminalMap.has(id)) return;
    const cols = Math.max(term.cols, 2);
    const rows = Math.max(term.rows, 2);
    try {
      await api.ptySpawn(id, cwd, shell, cols, rows);
      if (!terminalMap.has(id)) { await api.ptyKill(id); return; }
      await api.ptyResize(id, term.cols, term.rows);
    } catch (error) {
      term.write(`\r\n\x1b[31mFailed to start terminal: ${String(error)}\x1b[0m\r\n`);
      exitHandlers.get(id)?.();
    }
    if (terminalMap.has(id)) activate(id);
  };

  const closeTerminal = async (id: number) => {
    await api.ptyKill(id).catch(() => undefined);
    const session = terminalMap.get(id);
    session?.term.dispose();
    session?.host.remove();
    terminalMap.delete(id);
    outputHandlers.delete(id);
    pendingOutput.delete(id);
    exitHandlers.delete(id);
    setSessions((previous) => {
      const remaining = previous.filter((item) => item.id !== id);
      if (activeIdRef.current === id) {
        const next = remaining[remaining.length - 1]?.id ?? null;
        if (next !== null) {
          window.setTimeout(() => activate(next), 0);
        } else {
          setActiveId(null);
          activeIdRef.current = null;
        }
      }
      return remaining;
    });
  };

  useEffect(() => {
    if (api.isTauri) void api.ptyShells().then(setShells).catch(() => undefined);
  }, []);
  useEffect(() => { setSelectedShell(terminalConfig.shell); }, [terminalConfig.shell]);
  useEffect(() => on("terminal-open", (cwd: string) => {
    useStore.getState().setBottomVisible(true);
    useStore.getState().setBottomTab("terminal");
    startedRef.current = true;
    void spawnTerminal(undefined, cwd);
  }), [selectedShell, terminalConfig]);

  useEffect(() => {
    if (!api.isTauri) return;
    return () => {
      for (const [id, session] of terminalMap) {
        void api.ptyKill(id).catch(() => undefined);
        session.term.dispose();
        session.host.remove();
      }
      terminalMap.clear();
      outputHandlers.clear();
      pendingOutput.clear();
      exitHandlers.clear();
      startedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (api.isTauri && bottomVisible && bottomTab === "terminal" && !startedRef.current) {
      startedRef.current = true;
      void spawnTerminal();
    }
  }, [bottomVisible, bottomTab]);

  useEffect(() => {
    if (!bottomVisible || bottomTab !== "terminal") return;
    const id = activeId ?? sessions[0]?.id ?? null;
    if (id !== null) {
      window.requestAnimationFrame(() => activate(id));
    }
  }, [bottomVisible, bottomTab, activeId, sessions.length]);

  useEffect(() => {
    const wrapper = hostsRef.current;
    if (!wrapper) return;
    const observer = new ResizeObserver(() => {
      const state = useStore.getState();
      if (!state.bottomVisible || state.bottomTab !== "terminal") return;
      const id = activeIdRef.current;
      const session = id !== null ? terminalMap.get(id) : null;
      if (session && session.host.clientWidth > 0) {
        try {
          session.fit.fit();
        } catch {
          // ignore
        }
      }
    });
    observer.observe(wrapper);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    for (const session of terminalMap.values()) {
      session.term.options.cursorBlink = animationsEnabled;
    }
  }, [animationsEnabled]);

  useEffect(() => {
    for (const session of terminalMap.values()) {
      session.term.options.fontSize = terminalConfig.font_size;
      session.term.options.fontFamily = `"${terminalConfig.font_family.replace(/"/g, "")}", "Cascadia Code", Consolas, monospace`;
      session.term.options.fontWeight = "500";
      session.term.options.fontWeightBold = "700";
      session.term.options.lineHeight = 1.15;
      session.term.options.scrollback = terminalConfig.scrollback;
    }
    void document.fonts.ready.then(() => window.requestAnimationFrame(() => {
      for (const session of terminalMap.values()) {
        if (session.host.clientWidth > 0) { try { session.fit.fit(); } catch { /* Hidden panel. */ } }
      }
    }));
  }, [terminalConfig]);

  useEffect(() => {
    for (const session of terminalMap.values()) {
      session.term.options.theme = terminalTheme(theme);
    }
  }, [theme]);

  if (!api.isTauri) {
    return (
      <div className="empty-panel">
        <p>Terminal is only available in the desktop app.</p>
      </div>
    );
  }

  return (
    <div className="terminal-panel">
      <div className="terminal-toolbar">
        <select aria-label="Shell for new terminals" value={selectedShell} onChange={(event) => setSelectedShell(event.target.value)}>
          {shells.map((shell) => <option key={shell.command} value={shell.command}>{shell.label}</option>)}
          {selectedShell && !shells.some((shell) => shell.command === selectedShell) && <option value={selectedShell}>{baseName(selectedShell)}</option>}
        </select>
        <form className="terminal-find" onSubmit={(event) => {
          event.preventDefault();
          const term = activeTerm(); if (!term || !find) return;
          const buffer = term.buffer.active;
          for (let offset = 1; offset <= buffer.length; offset++) {
            const row = (findRow.current + offset) % buffer.length;
            const column = buffer.getLine(row)?.translateToString(true).toLowerCase().indexOf(find.toLowerCase()) ?? -1;
            if (column >= 0) { term.select(column, row, find.length); term.scrollToLine(row); findRow.current = row; return; }
          }
        }}><input aria-label="Search terminal output" placeholder="Find in output…" value={find} onChange={(event) => { setFind(event.target.value); findRow.current = -1; }} /><button title="Find next match" type="submit">Find next</button></form>
        <button className="small-button" onClick={() => activeTerm()?.clear()}>Clear</button>
      </div>
      <div className="terminal-tabs">
        {sessions.map((session) => (
          <div
            key={session.id}
            className={`terminal-tab ${
              activeId === session.id ? "active" : ""
            } ${session.dead ? "dead" : ""}`}
            title={`${session.cwd} · ${session.title}`}
            onClick={() => activate(session.id)}
            onDoubleClick={() => {
              const title = window.prompt("Terminal name", session.title);
              if (title?.trim()) setSessions((previous) => previous.map((item) => item.id === session.id ? { ...item, title: title.trim() } : item));
            }}
          >
            <TerminalIcon size={12} />
            <span>{session.title}</span><span className="terminal-session-status">{session.dead ? "Exited" : "●"}</span>
            <button
              className="terminal-tab-close"
              title="Close terminal"
              onClick={(event) => {
                event.stopPropagation();
                void closeTerminal(session.id);
              }}
            >
              <CloseIcon size={11} />
            </button>
          </div>
        ))}
        <button
          className="icon-button small"
          title="New terminal"
          onClick={() => void spawnTerminal()}
        >
          <PlusIcon size={12} />
        </button>
      </div>
      <div className="terminal-session-info">{sessions.find((item) => item.id === activeId)?.cwd ?? "No terminal session"}</div>
      <div className="terminal-hosts" ref={hostsRef} onContextMenu={(event) => {
        event.preventDefault(); event.stopPropagation();
        setContextMenu({ x: Math.min(event.clientX, window.innerWidth - 160), y: Math.min(event.clientY, window.innerHeight - 150) });
      }} />
      {sessions.length === 0 && <div className="terminal-empty"><button className="primary-button" onClick={() => void spawnTerminal()}>Start terminal</button></div>}
      {contextMenu && <div className="context-menu terminal-context-menu" style={{ left: contextMenu.x, top: contextMenu.y }} onMouseDown={(event) => event.stopPropagation()}>
        <button className="menu-item" onClick={copySelection} disabled={!activeTerm()?.hasSelection()}>Copy</button>
        <button className="menu-item" onClick={pasteClipboard}>Paste</button>
        <button className="menu-item" onClick={() => { activeTerm()?.selectAll(); setContextMenu(null); }}>Select All</button>
        <button className="menu-item" onClick={() => { activeTerm()?.clear(); setContextMenu(null); }}>Clear</button>
      </div>}
    </div>
  );
}
