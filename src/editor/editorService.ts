import type * as monaco from "monaco-editor";

let activeEditor: monaco.editor.IStandaloneCodeEditor | null = null;

export function setActiveEditor(
  editor: monaco.editor.IStandaloneCodeEditor | null
): void {
  activeEditor = editor;
}

export function getActiveEditor(): monaco.editor.IStandaloneCodeEditor | null {
  return activeEditor;
}

export async function formatActiveDocument(): Promise<void> {
  await activeEditor?.getAction("editor.action.formatDocument")?.run();
}

export async function goToLine(): Promise<void> {
  await activeEditor?.getAction("editor.action.gotoLine")?.run();
}

export async function goToSymbol(): Promise<void> {
  await activeEditor?.getAction("editor.action.quickOutline")?.run();
}

export async function findInFile(): Promise<void> {
  activeEditor?.focus();
  await activeEditor?.getAction("actions.find")?.run();
}

export async function replaceInFile(): Promise<void> {
  activeEditor?.focus();
  await activeEditor?.getAction("editor.action.startFindReplaceAction")?.run();
}
