import type { ZenConfig } from "../types";
import * as api from "../api";

export async function serverForLanguage(language: string, config: ZenConfig, root: string) {
  const launch = await api.resolveLanguageServer(language, root, config.lsp);
  if (launch && (language === "c" || language === "cpp") && !config.lsp.servers?.[language]?.command) {
    const buildDir = config.build.cmake_build_dir.trim();
    if (buildDir) launch.args.push("--compile-commands-dir=" + buildDir);
  }
  return launch;
}
