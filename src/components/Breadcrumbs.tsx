import { useMemo } from "react";
import { goToSymbol } from "../editor/editorService";
import { useStore } from "../store";
import type { OutlineSymbol } from "../types";
import { baseName, joinPath, pathKey, relativePath } from "../utils/path";
import { ChevronRightIcon, CommandIcon } from "./Icons";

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
