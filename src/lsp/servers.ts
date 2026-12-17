import type { ZenConfig } from "../types";
import * as api from "../api";

export interface ServerLaunch {
  command: string;
  args: string[];
}

export async function serverForLanguage(
  language: string,
  config: ZenConfig,
  root: string
): Promise<ServerLaunch | null> {
  const command = await api.discoverLanguageServer(language, root, config.lsp);
  if (!command) return null;
  if (language === "rust") {
    return {
      command,
      args: [...config.lsp.rust_analyzer_args],
    };
  }
  if (language === "cpp") {
    const args = ["--background-index"];
    const buildDir = config.build.cmake_build_dir.trim();
    if (buildDir) {
      args.push(`--compile-commands-dir=${buildDir}`);
    }
    args.push(...config.lsp.clangd_args);
    return {
      command,
      args,
    };
  }
  if (language === "python") {
    if (command.toLowerCase().includes("pyright-langserver")) {
      return {
        command,
        args: ["--stdio"],
      };
    }
    return {
      command,
      args: [],
    };
  }
  return null;
}
