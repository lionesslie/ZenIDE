import { Component, type ReactNode, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { CloseIcon, MaximizeIcon, MinimizeIcon, RestoreIcon } from "./Icons";

// WindowControls
export function WindowControls() {
  const [maximized,setMaximized]=useState(false);
  useEffect(()=>{
    const window=getCurrentWindow();let disposed=false;let stop:(()=>void)|undefined;
    const sync=()=>void window.isMaximized().then(value=>{if(!disposed)setMaximized(value);}).catch(()=>undefined);
    sync();void window.onResized(sync).then(unlisten=>{if(disposed)unlisten();else stop=unlisten;});
    return()=>{disposed=true;stop?.();};
  },[]);
  const window=getCurrentWindow();
  return <div className="window-controls">
    <button className="icon-button window-control" title="Minimize" aria-label="Minimize" onClick={()=>void window.minimize()}><MinimizeIcon size={13}/></button>
    <button className="icon-button window-control" title={maximized?"Restore":"Maximize"} aria-label={maximized?"Restore":"Maximize"} onClick={()=>void window.toggleMaximize()}>{maximized?<RestoreIcon size={13}/>:<MaximizeIcon size={13}/>}</button>
    <button className="icon-button window-control window-close" title="Close" aria-label="Close" onClick={()=>void window.close()}><CloseIcon size={13}/></button>
  </div>;
}

// AppBoundary
export class AppBoundary extends Component<{children:ReactNode}, {error:string|null}> {
  state: {error:string|null} = {error:null};
  static getDerivedStateFromError(error:unknown) { return {error:String(error)}; }
  componentDidCatch(error:unknown) {
    void invoke("ide_init_failed", {error:String(error)}).catch(() => undefined);
  }
  render() {
    return this.state.error ? <div className="app">
      <header className="menubar"><div style={{flex:1}} data-tauri-drag-region/><WindowControls/></header>
      <div className="empty-panel"><h2>ZenIDE encountered an interface error</h2><p>{this.state.error}</p>
        <button className="primary-button" onClick={() => window.location.reload()}>Reload interface</button>
      </div>
    </div> : this.props.children;
  }
}
