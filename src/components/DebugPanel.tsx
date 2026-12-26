import { useMemo, useState } from "react";
import { useStore } from "../store";
import { debugStep, evaluateWatch, startDebugging, stopDebugging, fetchVariables } from "../services/debugService";
import { relativePath } from "../utils/path";
import type { DebugVariable } from "../types";
import { BreakpointIcon, CloseIcon, ContinueIcon, PlayIcon, PlusIcon, RefreshIcon, StepIntoIcon, StepOutIcon, StepOverIcon, StopIcon, TrashIcon, ChevronDownIcon, ChevronRightIcon } from "./Icons";

// DebugPanel
export function DebugPanel() {
  const workspace = useStore((state) => state.workspace);
  const project = useStore((state) => state.project);
  const debugActive = useStore((state) => state.debugActive);
  const debugPaused = useStore((state) => state.debugPaused);
  const breakpoints = useStore((state) => state.breakpoints);
  const watches = useStore((state) => state.watches);
  const [watchInput, setWatchInput] = useState("");

  const grouped = useMemo(() => {
    const map = new Map<string, number[]>();
    for (const breakpoint of breakpoints) {
      const lines = map.get(breakpoint.path) ?? [];
      lines.push(breakpoint.line);
      map.set(breakpoint.path, lines);
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [breakpoints]);

  if (!workspace) {
    return (
      <div className="empty-panel">
        <p>Open a project to debug.</p>
      </div>
    );
  }

  const addWatch = () => {
    const expression = watchInput.trim();
    if (!expression) return;
    const index = useStore.getState().addWatch(expression);
    setWatchInput("");
    void evaluateWatch(index, expression);
  };

  return (
    <div className="debug-panel">
      <div className="debug-toolbar">
        <button
          className="icon-button"
          title="Start debugging"
          disabled={debugActive}
          onClick={() => void startDebugging()}
        >
          <PlayIcon size={16} />
        </button>
        <button
          className="icon-button"
          title="Durdur"
          disabled={!debugActive}
          onClick={() => void stopDebugging()}
        >
          <StopIcon size={16} />
        </button>
        <button
          className="icon-button"
          title="Devam et"
          disabled={!debugActive || !debugPaused}
          onClick={() => void debugStep("continue")}
        >
          <ContinueIcon size={16} />
        </button>
        <button
          className="icon-button"
          title="Step over"
          disabled={!debugActive || !debugPaused}
          onClick={() => void debugStep("next")}
        >
          <StepOverIcon size={16} />
        </button>
        <button
          className="icon-button"
          title="Step into"
          disabled={!debugActive || !debugPaused}
          onClick={() => void debugStep("stepIn")}
        >
          <StepIntoIcon size={16} />
        </button>
        <button
          className="icon-button"
          title="Step out"
          disabled={!debugActive || !debugPaused}
          onClick={() => void debugStep("stepOut")}
        >
          <StepOutIcon size={16} />
        </button>
      </div>
      <div className={`debug-state ${debugActive ? (debugPaused ? "paused" : "running") : ""}`}>
        {debugActive
          ? debugPaused
            ? "Paused"
            : "Running…"
          : "Ready"}
        {project && <span className="debug-project"> · {project.kind}</span>}
      </div>
      {!debugActive && (
        <div className="debug-hint">
          {project?.kind === "rust" || project?.kind === "cpp"
            ? "Uses lldb-dap. Path configurable in settings."
            : project?.kind === "python"
              ? "Uses debugpy (python -m debugpy.adapter)."
              : "Project type not detected."}
        </div>
      )}

      <div className="section-title">BREAKPOINTS</div>
      <div className="breakpoint-list">
        {grouped.length === 0 && (
          <div className="empty-panel small">
            Click line numbers in the editor to add breakpoints.
          </div>
        )}
        {grouped.map(([path, lines]) => (
          <div className="breakpoint-group" key={path}>
            <div className="breakpoint-file" title={path}>
              {relativePath(workspace, path)}
            </div>
            {lines.map((line) => (
              <div className="breakpoint-row" key={`${path}-${line}`}>
                <button
                  className="breakpoint-open"
                  onClick={() => void useStore.getState().openFile(path, line, 1)}
                  title="Go to line"
                >
                  <BreakpointIcon size={10} />
                  <span>Line {line}</span>
                </button>
                <button
                  className="icon-button small"
                  title="Remove breakpoint"
                  onClick={() => useStore.getState().removeBreakpoint(path, line)}
                >
                  <CloseIcon size={12} />
                </button>
              </div>
            ))}
          </div>
        ))}
        {breakpoints.length > 0 && (
          <button
            className="small-button"
            onClick={() => useStore.getState().clearBreakpoints()}
          >
            <TrashIcon size={12} /> Clear all
          </button>
        )}
      </div>

      <div className="section-title">WATCH</div>
      <form
        className="watch-form"
        onSubmit={(event) => {
          event.preventDefault();
          addWatch();
        }}
      >
        <input
          placeholder="Add expression…"
          value={watchInput}
          onChange={(event) => setWatchInput(event.target.value)}
        />
        <button className="icon-button small" type="submit" title="Ekle">
          <PlusIcon size={13} />
        </button>
      </form>
      <div className="watch-list">
        {watches.map((watch, index) => (
          <div className="watch-row" key={`${watch.expression}-${index}`}>
            <span className="watch-expression" title={watch.expression}>
              {watch.expression}
            </span>
            <span className={`watch-value ${watch.error ? "error" : ""}`}>
              {watch.value}
            </span>
            <button
              className="icon-button small"
              title="Re-evaluate"
              onClick={() => void evaluateWatch(index, watch.expression)}
            >
              <RefreshIcon size={12} />
            </button>
            <button
              className="icon-button small"
              title="Remove"
              onClick={() => useStore.getState().removeWatch(index)}
            >
              <CloseIcon size={12} />
            </button>
          </div>
        ))}
        {watches.length === 0 && (
          <div className="empty-panel small">No watch expressions.</div>
        )}
      </div>
    </div>
  );
}

// VariablesView
function VariableRow({
  variable,
  depth,
}: {
  variable: DebugVariable;
  depth: number;
}) {
  const [expanded, setExpanded] = useState(false);
  const [children, setChildren] = useState<DebugVariable[] | null>(null);
  const [loading, setLoading] = useState(false);
  const expandable = variable.variablesReference > 0;

  const toggle = async () => {
    if (!expandable) return;
    if (expanded) {
      setExpanded(false);
      return;
    }
    if (!children) {
      setLoading(true);
      try {
        const vars = await fetchVariables(variable.variablesReference);
        setChildren(vars);
      } finally {
        setLoading(false);
      }
    }
    setExpanded(true);
  };

  return (
    <div>
      <div
        className={`variable-row ${expandable ? "expandable" : ""}`}
        style={{ paddingLeft: 8 + depth * 12 }}
        onClick={() => void toggle()}
      >
        {expandable ? (
          expanded ? (
            <ChevronDownIcon size={11} />
          ) : (
            <ChevronRightIcon size={11} />
          )
        ) : (
          <span className="variable-spacer" />
        )}
        <span className="variable-name">{variable.name}</span>
        <span className="variable-value" title={variable.value}>
          {variable.value}
        </span>
        {variable.type && <span className="variable-type">{variable.type}</span>}
      </div>
      {expanded && loading && (
        <div
          className="variable-loading"
          style={{ paddingLeft: 24 + depth * 12 }}
        >
          loading…
        </div>
      )}
      {expanded &&
        !loading &&
        children?.map((child, index) => (
          <VariableRow
            key={`${child.name}-${index}`}
            variable={child}
            depth={depth + 1}
          />
        ))}
    </div>
  );
}

export function VariablesView() {
  const scopes = useStore((state) => state.debugScopes);
  const debugActive = useStore((state) => state.debugActive);

  if (!debugActive) {
    return (
      <div className="empty-panel small">
        Start a debug session to see variables.
      </div>
    );
  }

  if (scopes.length === 0) {
    return (
      <div className="empty-panel small">
        No variables. Scopes appear here when paused.
      </div>
    );
  }

  return (
    <div className="variables-view">
      {scopes.map((scope) => (
        <div className="scope-group" key={`${scope.name}-${scope.variablesReference}`}>
          <div className="scope-title">{scope.name}</div>
          {scope.variables.length === 0 && (
            <div className="empty-panel small">Empty scope.</div>
          )}
          {scope.variables.map((variable, index) => (
            <VariableRow
              key={`${variable.name}-${index}`}
              variable={variable}
              depth={0}
            />
          ))}
        </div>
      ))}
    </div>
  );
}
