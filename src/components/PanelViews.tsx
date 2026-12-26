import { useEffect, useMemo, useRef, useState } from "react";
import { useStore } from "../store";
import { killTask } from "../services/taskService";
import { evaluateConsole } from "../services/debugService";
import { relativePath } from "../utils/path";
import type { Problem } from "../types";
import { StopIcon, TrashIcon, ErrorIcon, InfoIcon, WarningIcon } from "./Icons";

// OutputPanel
export function OutputPanel() {
  const tasks = useStore((state) => state.tasks);
  const activeTaskId = useStore((state) => state.activeTaskId);
  const outputRef = useRef<HTMLPreElement>(null);
  const activeTask =
    tasks.find((task) => task.id === activeTaskId) ?? tasks[tasks.length - 1];

  useEffect(() => {
    const element = outputRef.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [activeTask?.output]);

  if (tasks.length === 0) {
    return (
      <div className="empty-panel">
        <p>No task output yet.</p>
        <p className="welcome-muted">
          Start a task using Build, Run or Test commands.
        </p>
      </div>
    );
  }

  return (
    <div className="output-panel">
      <div className="output-toolbar">
        <div className="output-tasks">
          {tasks.map((task) => (
            <button
              key={task.id}
              className={`output-task ${
                task.id === activeTask?.id ? "active" : ""
              }`}
              onClick={() => useStore.setState({ activeTaskId: task.id })}
              title={task.name}
            >
              <span className="output-task-name">{task.name}</span>
              <span
                className={`output-task-status ${
                  task.running
                    ? "running"
                    : task.code === 0
                      ? "success"
                      : "failed"
                }`}
              >
                {task.running ? "…" : task.code ?? "?"}
              </span>
            </button>
          ))}
        </div>
        <div className="output-actions">
          {activeTask?.running && (
            <button
              className="icon-button small"
              title="Stop task"
              onClick={() => void killTask(activeTask.id)}
            >
              <StopIcon size={13} />
            </button>
          )}
          <button
            className="icon-button small"
            title="Clear tasks"
            onClick={() => useStore.getState().clearTasks()}
          >
            <TrashIcon size={13} />
          </button>
        </div>
      </div>
      <pre className="output-content" ref={outputRef}>
        {activeTask?.output ?? ""}
        {activeTask && !activeTask.running && (
          <span className="output-exit">
            {`\n[Task ${activeTask.code === 0 ? "completed" : "failed"} (exit code ${activeTask.code ?? "?"})]`}
          </span>
        )}
      </pre>
    </div>
  );
}

// ProblemsPanel
function severityIcon(severity: number) {
  if (severity === 1) return <ErrorIcon size={13} className="severity-error" />;
  if (severity === 2)
    return <WarningIcon size={13} className="severity-warning" />;
  return <InfoIcon size={13} className="severity-info" />;
}

function severityLabel(severity: number): string {
  if (severity === 1) return "Error";
  if (severity === 2) return "Warning";
  return "Info";
}

export function ProblemsPanel() {
  const allProblems = useStore((state) => state.problems);
  const showDiagnostics = useStore((state) => state.config.ui.show_diagnostics);
  const problems = showDiagnostics ? allProblems : [];
  const workspace = useStore((state) => state.workspace);
  const [filter, setFilter] = useState<"all" | "error" | "warning">("all");

  const filtered = useMemo(() => {
    if (filter === "error") return problems.filter((item) => item.severity === 1);
    if (filter === "warning")
      return problems.filter((item) => item.severity === 2);
    return problems;
  }, [problems, filter]);

  const groups = useMemo(() => {
    const map = new Map<string, Problem[]>();
    for (const problem of filtered) {
      const list = map.get(problem.path) ?? [];
      list.push(problem);
      map.set(problem.path, list);
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [filtered]);

  const errors = problems.filter((item) => item.severity === 1).length;
  const warnings = problems.filter((item) => item.severity === 2).length;

  return (
    <div className="problems-panel">
      <div className="problems-toolbar">
        <button
          className={`filter-chip ${filter === "all" ? "active" : ""}`}
          onClick={() => setFilter("all")}
        >
          All ({problems.length})
        </button>
        <button
          className={`filter-chip ${filter === "error" ? "active" : ""}`}
          onClick={() => setFilter("error")}
        >
          Errors ({errors})
        </button>
        <button
          className={`filter-chip ${filter === "warning" ? "active" : ""}`}
          onClick={() => setFilter("warning")}
        >
          Warnings ({warnings})
        </button>
      </div>
      {filtered.length === 0 ? (
        <div className="empty-panel small">
          {problems.length === 0
            ? "No problems. Results appear here when language servers are ready."
            : "No problems match this filter."}
        </div>
      ) : (
        <div className="problems-list">
          {groups.map(([path, items]) => (
            <div className="problem-group" key={path}>
              <div className="problem-file" title={path}>
                {workspace ? relativePath(workspace, path) : path}
              </div>
              {items.map((problem, index) => (
                <button
                  className="problem-row"
                  key={`${path}-${problem.line}-${problem.column}-${index}`}
                  onClick={() =>
                    void useStore
                      .getState()
                      .openFile(problem.path, problem.line, problem.column)
                  }
                  title={`${severityLabel(problem.severity)}: ${problem.message}`}
                >
                  {severityIcon(problem.severity)}
                  <span className="problem-message">{problem.message}</span>
                  <span className="problem-location">
                    {problem.line}:{problem.column}
                  </span>
                  {problem.source && (
                    <span className="problem-source">{problem.source}</span>
                  )}
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// DebugConsole
export function DebugConsole() {
  const output = useStore((state) => state.debugOutput);
  const debugActive = useStore((state) => state.debugActive);
  const debugPaused = useStore((state) => state.debugPaused);
  const [input, setInput] = useState("");
  const outputRef = useRef<HTMLPreElement>(null);

  useEffect(() => {
    const element = outputRef.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [output]);

  const submit = () => {
    const expression = input.trim();
    if (!expression) return;
    setInput("");
    void evaluateConsole(expression);
  };

  return (
    <div className="debug-console">
      <pre className="debug-console-output" ref={outputRef}>
        {output || "Debug console. Output appears when a session starts."}
      </pre>
      <form
        className="debug-console-input"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <span className="debug-console-prompt">{">"}</span>
        <input
          placeholder={
            debugActive
              ? debugPaused
                ? "Evaluate expression…"
                : "Program running…"
              : "No debug session"
          }
          value={input}
          disabled={!debugActive}
          onChange={(event) => setInput(event.target.value)}
        />
        <button className="small-button" type="submit" disabled={!debugActive || !input.trim()}>
          Send
        </button>
      </form>
    </div>
  );
}
