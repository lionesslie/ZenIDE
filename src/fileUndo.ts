import { emit } from "./bus";

interface FileUndoAction {
  label: string;
  undo: () => Promise<void>;
}

const history: FileUndoAction[] = [];
let undoing = false;

export function canUndoFileOperation(): boolean {
  return history.length > 0 && !undoing;
}

export function recordFileOperation(action: FileUndoAction): void {
  history.push(action);
  if (history.length > 30) history.shift();
  emit("file-undo-changed", canUndoFileOperation());
}

export function clearFileOperationHistory(): void {
  history.length = 0;
  emit("file-undo-changed", false);
}

export async function undoFileOperation(): Promise<string | null> {
  if (undoing) return null;
  const action = history[history.length - 1];
  if (!action) return null;
  undoing = true;
  emit("file-undo-changed", false);
  try {
    await action.undo();
    if (history[history.length - 1] === action) history.pop();
    return action.label;
  } finally {
    undoing = false;
    emit("file-undo-changed", canUndoFileOperation());
  }
}
