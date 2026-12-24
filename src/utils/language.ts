import catalog from "../../languages.json";
import { baseName } from "./path";

// Browser preview and synchronous UI labels share the native language catalog.
export function detectLanguage(path: string): string {
  const name = baseName(path).toLowerCase();
  const exact = catalog.find((language) => language.filenames.some((file) => file.toLowerCase() === name));
  if (exact) return exact.id;
  if (name.startsWith(".env.")) return "ini";
  return catalog.find((language) => language.extensions.some((ext) => name.endsWith("." + ext)))?.id ?? "plaintext";
}
export function languageLabel(language: string): string {
  return catalog.find((item) => item.id === language)?.label ?? language;
}
export const lspLanguages = catalog.map((item) => item.id);
