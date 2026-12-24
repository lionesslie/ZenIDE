import { useEffect, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import catalog from "../../languages.json";
import servers from "../../servers.json";
import * as api from "../api";
import { useStore } from "../store";
import { runManagedTask } from "../services/taskService";
import { lspManager } from "../lsp/LspManager";
import type { LspConfig } from "../types";

export function LanguageServersSettings({ config, onChange }: { config: LspConfig; onChange: (value: Partial<LspConfig>) => void }) {
  const workspace = useStore((state) => state.workspace);
  const home = useStore((state) => state.home);
  const tasks = useStore((state) => state.tasks);
  const installing = tasks.some((task) => task.running && task.name.startsWith("Install "));
  const [detected, setDetected] = useState<Record<string, string | null>>({});
  const [query, setQuery] = useState("");
  const [scanning, setScanning] = useState(false);
  const [selected, setSelected] = useState("rust");
  const [argsText, setArgsText] = useState("[]");
  const [argsError, setArgsError] = useState("");
  const [message, setMessage] = useState("");
  const scanVersion = useRef(0);
  const configRef = useRef(config);
  configRef.current = config;
  const scan = async () => {
    const version = ++scanVersion.current;
    setScanning(true);
    try {
      const found = await api.scanLanguageServers(workspace ?? home ?? "", configRef.current);
      if (version === scanVersion.current) setDetected(Object.fromEntries(found.map((item) => [item.id, item.command])));
    } catch (error) { setMessage(String(error)); }
    finally { if (version === scanVersion.current) setScanning(false); }
  };
  useEffect(() => { void scan(); }, [workspace, home]);
  const selectedSpec = servers.find((server) => server.id === catalog.find((lang) => lang.id === selected)?.server);
  const custom = config.servers?.[selected];
  useEffect(() => {
    setArgsText(JSON.stringify(custom?.args ?? selectedSpec?.args ?? []));
    setArgsError("");
  }, [selected, JSON.stringify(custom?.args)]);
  const update = (patch: Partial<{ command: string; args: string[] }>) => {
    onChange({ servers: { ...config.servers, [selected]: { command: custom?.command ?? "", args: custom?.args ?? selectedSpec?.args ?? [], ...patch } } });
  };
  const install = async (server: typeof servers[number]) => {
    setMessage("Installing " + server.label + ". Progress is available in Output; Stop cancels the task.");
    const code = await runManagedTask("Install " + server.label, (taskId) => api.installLanguageServer(server.id, taskId));
    await scan();
    if (code === 0) {
      setMessage(server.label + " installed. Saved settings are used when reconnecting.");
      await lspManager.reopenAll();
    } else setMessage(server.label + " installation failed or was stopped. See Output for details.");
  };
  return <>
    <p className="settings-hint">Syntax highlighting works without a server. Native discovery checks project tools, virtual environments, PATH and ZenIDE-managed installations. Servers start when a file is opened.</p>
    <div className="language-tools-bar">
      <input className="form-input" aria-label="Filter language servers" placeholder="Find a language or server…" value={query} onChange={(event) => setQuery(event.target.value)} />
      <button className="small-button" disabled={scanning} onClick={() => void scan()}>{scanning ? "Scanning…" : "Scan installed"}</button>
      <button className="small-button" onClick={() => void lspManager.reopenAll()}>Restart servers</button>
    </div>
    {message && <p className="settings-hint" role="status">{message}</p>}
    <div className="language-server-list">
      {servers.filter((server) => (server.label + " " + server.commands.join(" ")).toLowerCase().includes(query.toLowerCase())).map((server) => {
        const path = detected[server.id];
        const busy = tasks.some((task) => task.running && task.name === "Install " + server.label);
        return <div className="language-server-card" key={server.id}>
          <div className="language-server-heading"><strong>{server.label}</strong><span className={path ? "server-found" : "settings-hint"}>{path ? "Detected" : scanning ? "Checking…" : "Syntax only"}</span></div>
          <div className="language-server-path" title={path ?? server.requirement}>{path ?? server.requirement}</div>
          <div className="language-server-actions">
            {server.installer && !path && <button className="small-button" disabled={installing} onClick={() => void install(server)}>{busy ? "Installing…" : "Install"}</button>}
            <button className="small-button" onClick={() => void api.openServerGuide(server.id).catch((error) => setMessage(String(error)))}>Installation guide</button>
            <button className="small-button" onClick={() => setSelected(catalog.find((lang) => lang.server === server.id)?.id ?? "plaintext")}>Configure</button>
          </div>
        </div>;
      })}
    </div>
    <h4>Custom language server</h4>
    <p className="settings-hint">Any listed language can use a custom stdio LSP. Leave the command blank for automatic discovery. Save settings to connect. Arguments are a JSON array, so paths containing spaces stay intact.</p>
    <div className="settings-row"><label className="settings-label">Language</label><select className="form-input" value={selected} onChange={(event) => setSelected(event.target.value)}>{catalog.map((lang) => <option key={lang.id} value={lang.id}>{lang.label}</option>)}</select></div>
    <div className="settings-row"><label className="settings-label">Command / executable</label><input className="form-input" value={custom?.command ?? ""} placeholder={selectedSpec?.commands[0] ?? "Path to language server"} onChange={(event) => update({ command: event.target.value })} /><button className="small-button" onClick={() => void open({ multiple: false, title: "Select language server" }).then((path) => { if (typeof path === "string") update({ command: path }); })}>Browse</button></div>
    <div className="settings-row"><label className="settings-label">Arguments (JSON)</label><input className="form-input" value={argsText} onChange={(event) => {
      const value = event.target.value; setArgsText(value);
      try { const args: unknown = JSON.parse(value); if (!Array.isArray(args) || args.some((arg) => typeof arg !== "string")) throw new Error(); update({ args }); setArgsError(""); }
      catch { setArgsError('Use an array of strings, e.g. ["--stdio"]. Last valid arguments are retained.'); }
    }} /></div>
    {argsError && <p className="tree-error">{argsError}</p>}
  </>;
}
