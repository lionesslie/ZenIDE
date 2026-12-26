import { useEffect, useMemo, useState } from "react";
import * as api from "../api";
import { on } from "../bus";
import { useStore } from "../store";
import { relativePath } from "../utils/path";
import type { SearchMatch } from "../types";
import { ChevronRightIcon, PencilIcon, SearchIcon } from "./Icons";

export function SearchPanel() {
  const workspace = useStore((state) => state.workspace);
  const excludes = useStore((state) => state.config.explorer.exclude);
  const [query, setQuery] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [results, setResults] = useState<SearchMatch[]>([]);
  const [busy, setBusy] = useState(false);
  const [searched, setSearched] = useState(false);
  const [replaceVisible, setReplaceVisible] = useState(false);
  const [replacement, setReplacement] = useState("");
  const [replacing, setReplacing] = useState(false);

  useEffect(
    () =>
      on("show-search-replace", () => {
        setReplaceVisible(true);
      }),
    []
  );

  const groups = useMemo(() => {
    const map = new Map<string, SearchMatch[]>();
    for (const match of results) {
      const list = map.get(match.path) ?? [];
      list.push(match);
      map.set(match.path, list);
    }
    return [...map.entries()];
  }, [results]);

  const runSearch = async () => {
    if (!workspace || !query.trim()) {
      setResults([]);
      setSearched(false);
      return;
    }
    setBusy(true);
    try {
      const matches = await api.searchInFiles(
        workspace,
        query.trim(),
        caseSensitive,
        excludes
      );
      setResults(matches);
      setSearched(true);
    } catch (error) {
      useStore.getState().toast(String(error), "error");
    } finally {
      setBusy(false);
    }
  };

  const runReplaceAll = async () => {
    if (!workspace || !query.trim() || results.length === 0) return;
    const paths = [...new Set(results.map((match) => match.path))];
    const confirmed = window.confirm(
      `Replace all matches of "${query.trim()}" in ${paths.length} file(s)?`
    );
    if (!confirmed) return;

    setReplacing(true);
    try {
      const summary = await useStore
        .getState()
        .replaceAcrossFiles(
          paths,
          query.trim(),
          replacement,
          caseSensitive
        );
      useStore
        .getState()
        .toast(
          `${summary.occurrences} occurrence(s) replaced in ${summary.files} file(s).`,
          "info"
        );
      if (summary.files > 0) await runSearch();
    } catch (error) {
      useStore.getState().toast(String(error), "error");
    } finally {
      setReplacing(false);
    }
  };

  if (!workspace) {
    return (
      <div className="empty-panel">
        <p>Open a folder to search.</p>
      </div>
    );
  }

  return (
    <div className="search-panel">
      <form
        className="search-form"
        onSubmit={(event) => {
          event.preventDefault();
          void runSearch();
        }}
      >
        <div className="search-input-row">
          <SearchIcon size={14} />
          <input
            autoFocus
            placeholder="Search in project…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <div className="search-options">
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={caseSensitive}
              onChange={(event) => setCaseSensitive(event.target.checked)}
            />
            Case sensitive
          </label>
          <div className="search-actions">
            <button
              className="small-button search-toggle"
              type="button"
              onClick={() => setReplaceVisible((visible) => !visible)}
              title="Toggle replace"
            >
              <ChevronRightIcon
                size={12}
                className={replaceVisible ? "icon-open" : undefined}
              />
              Replace
            </button>
            <button className="small-button" type="submit" disabled={busy}>
              {busy ? "Searching…" : "Search"}
            </button>
          </div>
        </div>
        {replaceVisible && (
          <div className="search-input-row replace-row">
            <PencilIcon size={14} />
            <input
              placeholder="Replace with…"
              value={replacement}
              onChange={(event) => setReplacement(event.target.value)}
            />
            <button
              className="small-button"
              type="button"
              disabled={!searched || results.length === 0 || replacing}
              onClick={() => void runReplaceAll()}
            >
              {replacing ? "Replacing…" : "Replace All"}
            </button>
          </div>
        )}
      </form>
      <div className="search-summary">
        {searched && !busy && (
          <span>
            {results.length} results, {groups.length} files
            {results.length >= 800 ? " (limit)" : ""}
          </span>
        )}
      </div>
      <div className="search-results">
        {groups.map(([path, matches]) => (
          <div className="search-group" key={path}>
            <div className="search-file" title={path}>
              <span className="search-file-name">
                {relativePath(workspace, path)}
              </span>
              <span className="search-file-count">{matches.length}</span>
            </div>
            {matches.map((match, index) => (
              <button
                className="search-hit"
                key={`${path}-${match.line}-${index}`}
                onClick={() =>
                  void useStore
                    .getState()
                    .openFile(match.path, match.line, match.column)
                }
              >
                <span className="search-line">{match.line}</span>
                <span className="search-preview">{match.preview}</span>
              </button>
            ))}
          </div>
        ))}
        {searched && !busy && results.length === 0 && (
          <div className="empty-panel small">No results found.</div>
        )}
      </div>
    </div>
  );
}
