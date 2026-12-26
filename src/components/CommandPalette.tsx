import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { getCommands, type AppCommand } from "../commands";
import { useStore } from "../store";
import { CommandIcon } from "./Icons";

function matchScore(command: AppCommand, query: string): number | null {
  const needle = query.trim().toLowerCase();
  if (!needle) return 0;
  const title = command.title.toLowerCase();
  const category = command.category.toLowerCase();
  if (title.startsWith(needle)) return 100;
  if (title.includes(needle)) return 80;
  if (category.includes(needle)) return 60;
  const haystack = `${category} ${title}`;
  let index = 0;
  let first = -1;
  let last = -1;
  for (const char of needle) {
    const found = haystack.indexOf(char, index);
    if (found === -1) return null;
    if (first === -1) first = found;
    last = found;
    index = found + 1;
  }
  return 40 - Math.min(30, last - first);
}

export function CommandPalette() {
  const open = useStore((state) => state.commandPaletteOpen);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const commands = useMemo(() => (open ? getCommands() : []), [open]);

  const results = useMemo(() => {
    const scored = commands
      .map((command) => ({ command, score: matchScore(command, query) }))
      .filter(
        (item): item is { command: AppCommand; score: number } =>
          item.score !== null
      );
    if (query.trim()) {
      scored.sort((a, b) => b.score - a.score);
    }
    return scored.map((item) => item.command);
  }, [commands, query]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setSelected(0);
    window.setTimeout(() => inputRef.current?.focus(), 0);
  }, [open]);

  useEffect(() => {
    setSelected(0);
  }, [query]);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const item = list.querySelector<HTMLElement>(
      `[data-command-index="${selected}"]`
    );
    item?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  if (!open) return null;

  const close = () => useStore.getState().setCommandPaletteOpen(false);

  const execute = async (command: AppCommand) => {
    close();
    await command.run();
  };

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      close();
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setSelected((value) =>
        results.length === 0 ? 0 : (value + 1) % results.length
      );
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setSelected((value) =>
        results.length === 0
          ? 0
          : (value - 1 + results.length) % results.length
      );
      return;
    }
    if (event.key === "Home") {
      event.preventDefault();
      setSelected(0);
      return;
    }
    if (event.key === "End") {
      event.preventDefault();
      setSelected(Math.max(0, results.length - 1));
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const command = results[selected];
      if (command) void execute(command);
    }
  };

  return (
    <div
      className="overlay overlay-top"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div className="quick-open command-palette">
        <div className="command-input-row">
          <CommandIcon size={15} />
          <input
            ref={inputRef}
            className="quick-open-input command-input"
            placeholder="Type a command… (Esc to close)"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={handleKeyDown}
          />
        </div>
        <div className="quick-open-results command-results" ref={listRef}>
          {results.length === 0 && (
            <div className="quick-open-hint">No matching commands.</div>
          )}
          {results.map((command, index) => {
            const showCategory =
              index === 0 || results[index - 1].category !== command.category;
            return (
              <Fragment key={command.id}>
                {showCategory && (
                  <div className="command-category">{command.category}</div>
                )}
                <button
                  type="button"
                  data-command-index={index}
                  className={`quick-open-item command-item ${
                    index === selected ? "selected" : ""
                  }`}
                  onMouseEnter={() => setSelected(index)}
                  onClick={() => void execute(command)}
                >
                  <span className="command-title">{command.title}</span>
                  {command.keybinding && (
                    <span className="command-shortcut">
                      {command.keybinding}
                    </span>
                  )}
                </button>
              </Fragment>
            );
          })}
        </div>
        <div className="command-footer">
          <span>↑↓ navigate</span>
          <span>Enter run</span>
          <span>Esc close</span>
        </div>
      </div>
    </div>
  );
}
