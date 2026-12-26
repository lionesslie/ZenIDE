import { invoke } from "@tauri-apps/api/core";
import { createRoot } from "react-dom/client";
import "./styles.css";

const container = document.getElementById("root");
if (container) {
  const entry = ("__TAURI_INTERNALS__" in window ? invoke<{launcher:boolean}>("startup_context") : Promise.resolve({launcher:new URLSearchParams(window.location.search).get("view")==="launcher"})).then(({launcher}) => launcher ? import("./launcher/Launcher").then((module) => module.mountLauncher(container)) : import("./ideEntry").then((module) => module.mountIde(container)));
  void entry.catch((error) => {
    createRoot(container).render(<div className="empty-panel"><h2>ZenIDE could not initialize</h2><p>{String(error)}</p><button className="primary-button" onClick={() => window.location.reload()}>Retry</button></div>);
    if ("__TAURI_INTERNALS__" in window) void invoke("ide_init_failed", {error:String(error)}).catch(() => undefined);
  });
}
