import { useEffect,useRef,useState } from "react";
import { createRoot } from "react-dom/client";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Pin,Plus,FolderOpen,GitBranch,MoreHorizontal,Trash2,Search,ArrowLeft,ArrowUpCircle } from "lucide-react";
import * as api from "./api";
import { getConfig,openFolderDialog,homeDir,onEvent } from "../api";
import { applyThemeVariables,applyEditorFont,applyUiSettings } from "../config";
import type {ZenConfig} from "../types";
import catalog from "../../languages.json";
import icon from "../assets/icon.png";
import {WindowControls} from "../components/WindowControls";
import {AppBoundary} from "../components/WindowControls";
import {ProjectForm} from "../components/ProjectForm";
import {Updates} from "./Updates";
import "./launcher.css";

type Page="projects"|"new"|"clone"|"updates";
function Launcher(){
  const [page,setPage]=useState<Page>("projects");const [projects,setProjects]=useState<api.Project[]>([]);
  const [query,setQuery]=useState("");const queryRef=useRef("");queryRef.current=query;
  const [error,setError]=useState("");const [busy,setBusy]=useState(false);const [loading,setLoading]=useState(true);const [discovering,setDiscovering]=useState(false);
  const [home,setHome]=useState("");const [repository,setRepository]=useState("");const [cloneName,setCloneName]=useState("");const [parent,setParent]=useState("");const [cloned,setCloned]=useState<string|null>(null);
  const [cloneProgress,setCloneProgress]=useState<{received:number;total:number;stage:string}|null>(null);
  const [context,setContext]=useState<{x:number;y:number;project:api.Project}|null>(null);
  const [updateAvailable,setUpdateAvailable]=useState(false);const sequence=useRef(0);
  useEffect(()=>{
    const blockContextMenu=(event:MouseEvent)=>{event.preventDefault();event.stopPropagation();};
    window.addEventListener("contextmenu",blockContextMenu,true);
    return()=>window.removeEventListener("contextmenu",blockContextMenu,true);
  },[]);
  const refresh=async()=>{const seq=++sequence.current;try{const rows=await api.projects(queryRef.current);if(seq===sequence.current)setProjects(rows);}catch(error){setError(String(error));}finally{if(seq===sequence.current)setLoading(false);}};
  useEffect(()=>{
    let live=true;const stops:(()=>void)[]=[];
    void (async()=>{
      const [config,home,startup]=await Promise.all([getConfig(),homeDir(),api.startupContext()]);
      if(!live)return;applyThemeVariables(config.theme);applyEditorFont(config.editor);applyUiSettings(config.ui,config.explorer);setHome(home);setParent(home);if(startup.error)setError(startup.error);
      await api.importLegacy(localStorage.getItem("zenide.recent"));
      await refresh();if(!live)return;await api.ready();setDiscovering(true);
      void api.discover().then(()=>{if(live)void refresh();}).catch(error=>{if(live)setError(String(error));}).finally(()=>{if(live)setDiscovering(false);});
    })().catch(error=>{if(live){setLoading(false);setError(String(error));}});
    void onEvent<ZenConfig>("config-changed",config=>{applyThemeVariables(config.theme);applyEditorFont(config.editor);applyUiSettings(config.ui,config.explorer);}).then(stop=>{if(live)stops.push(stop);else stop();});
    void api.cloneProgress(value=>{if(live)setCloneProgress(value);}).then(stop=>{if(live)stops.push(stop);else stop();});
    return()=>{live=false;stops.forEach(stop=>stop());};
  },[]);
  useEffect(()=>{const timer=window.setTimeout(()=>void refresh(),120);return()=>window.clearTimeout(timer);},[query]);
  useEffect(()=>{if(!context)return;const close=()=>setContext(null);window.addEventListener("click",close);window.addEventListener("blur",close);return()=>{window.removeEventListener("click",close);window.removeEventListener("blur",close);};},[context]);
  const launch=async(path:string)=>{setBusy(true);setError("");try{await api.launch(path);}catch(error){setError(String(error));throw error;}finally{setBusy(false);}};
  const open=async()=>{try{const path=await openFolderDialog();if(path)await launch(path);}catch(error){setError(String(error));}};
  const pin=async(project:api.Project)=>{try{await api.pin(project.path,!project.pinned);await refresh();}catch(error){setError(String(error));}setContext(null);};
  const remove=async(project:api.Project)=>{try{await api.remove(project.path);await refresh();}catch(error){setError(String(error));}setContext(null);};
  const clone=async()=>{setBusy(true);setError("");setCloneProgress(null);try{const path=cloned??await api.clone(repository.trim(),parent,cloneName.trim());setCloned(path);await api.launch(path);}catch(error){setError(String(error));}finally{setBusy(false);}};
  return <div className="app launcher-shell">
    <header className="menubar launcher-titlebar"><div className="menubar-brand" data-tauri-drag-region onDoubleClick={()=>void getCurrentWindow().toggleMaximize()}><img src={icon} alt="ZenIDE" className="brand-mark brand-icon" draggable={false}/><span className="brand-name">ZenIDE</span><span className="brand-project">Projects</span></div><div className="launcher-drag-space" data-tauri-drag-region/><WindowControls/></header>
    <main className="launcher-main"><aside className="launcher-sidebar"><div className="launcher-brand"><img src={icon} alt="" draggable={false}/><h1>ZenIDE</h1><p>Your projects, ready to work.</p></div>
      <button className={page==="projects"?"active":""} disabled={busy} onClick={()=>setPage("projects")}><FolderOpen size={16}/>Projects</button>
      <button className={page==="new"?"active":""} disabled={busy} onClick={()=>setPage("new")}><Plus size={16}/>New Project</button>
      <button disabled={busy} onClick={()=>void open()}><FolderOpen size={16}/>Open Project</button>
      <button className={page==="clone"?"active":""} disabled={busy} onClick={()=>setPage("clone")}><GitBranch size={16}/>Clone Repository</button>
      <div className="launcher-sidebar-spacer"/><button className={page==="updates"?"active":""} disabled={busy} onClick={()=>setPage("updates")}><ArrowUpCircle size={16}/>Updates{updateAvailable&&<span className="launcher-update-dot"/>}</button>
    </aside><section className="launcher-content">
      {page!=="projects"&&<button className="launcher-back" disabled={busy} onClick={()=>setPage("projects")}><ArrowLeft size={14}/>Projects</button>}
      {page==="projects"&&<><div className="launcher-section-title"><h2>Recent Projects</h2><span className="settings-hint">{discovering?"Detecting projects…":`${projects.length} projects`}</span></div><label className="launcher-search"><Search size={15}/><input aria-label="Search recent projects" autoFocus placeholder="Search name, path or language" value={query} disabled={busy} onChange={event=>setQuery(event.target.value)}/></label>
        <div className="launcher-projects">{projects.map(project=><div key={project.path} className={`launcher-project ${!project.exists?"missing":""}`} role="button" tabIndex={busy?-1:0} onDoubleClick={event=>{if(!(event.target as HTMLElement).closest("button")&&!busy&&project.exists)void launch(project.path).catch(()=>undefined);}} onKeyDown={event=>{if(event.target===event.currentTarget&&event.key==="Enter"&&!busy&&project.exists)void launch(project.path).catch(()=>undefined);}}>
          <FolderOpen size={20}/><div className="launcher-project-info"><button className="launcher-project-name" disabled={busy||!project.exists} onClick={()=>void launch(project.path).catch(()=>undefined)}>{project.name}</button><span title={project.path}>{project.path}</span><small>{project.exists?(project.languages.map(id=>catalog.find(language=>language.id===id)?.label??id).join(" · ")||"Empty project")+(!project.last_opened?" · Detected":""):"Directory not found"}</small></div>
          <button className={`icon-button ${project.pinned?"pinned":""}`} disabled={busy} title={project.pinned?"Unpin project":"Pin project"} onDoubleClick={event=>event.stopPropagation()} onClick={event=>{event.stopPropagation();void pin(project);}}><Pin size={14}/></button><button className="icon-button" disabled={busy} title="Project actions" onDoubleClick={event=>event.stopPropagation()} onClick={event=>{event.stopPropagation();setContext({x:Math.min(event.clientX,window.innerWidth-210),y:Math.min(event.clientY,window.innerHeight-115),project});}}><MoreHorizontal size={15}/></button>
        </div>)}{!loading&&!projects.length&&<div className="launcher-empty"><h3>{query?"No matching projects":"Start a project"}</h3><p>{query?"Try a different name, path or language.":"Create a project, open a folder, or clone a repository."}</p></div>}{loading&&<p className="settings-hint">Loading projects…</p>}</div></>}
      {page==="new"&&<><h2>New Project</h2><ProjectForm initialLocation={home} onBusy={setBusy} onCreated={path=>api.launch(path)}/></>}
      {page==="clone"&&<><h2>Clone Git Repository</h2><form className="project-form" onSubmit={event=>{event.preventDefault();void clone();}}><label className="project-field">Repository<input className="form-input" required disabled={busy||!!cloned} placeholder="https://github.com/owner/repository.git" value={repository} onChange={event=>setRepository(event.target.value)}/></label><label className="project-field">Project name<input className="form-input" required disabled={busy||!!cloned} value={cloneName} onChange={event=>setCloneName(event.target.value)}/></label><label className="project-field">Location<div className="project-location"><input className="form-input" required disabled={busy||!!cloned} value={parent} onChange={event=>setParent(event.target.value)}/><button type="button" className="small-button" disabled={busy||!!cloned} onClick={()=>void openFolderDialog().then(path=>{if(path)setParent(path);}).catch(error=>setError(String(error)))}>Browse</button></div></label>{cloneProgress&&<p role="status">{cloneProgress.stage}: {cloneProgress.received}/{cloneProgress.total}</p>}<div className="project-form-actions"><button className="primary-button" disabled={busy||!repository.trim()||!cloneName.trim()||!parent.trim()}>{busy?"Cloning / opening…":cloned?"Open cloned project":"Clone and Open"}</button>{busy&&<button type="button" className="small-button" onClick={()=>void api.cancelClone()}>Cancel clone</button>}</div>{cloned&&<p className="settings-hint">Repository cloned to {cloned}. Opening can be retried.</p>}</form></>}
      <div style={{display:page==="updates"?"block":"none"}}><h2>Updates</h2><Updates automatic onAvailable={setUpdateAvailable}/></div>
      {busy&&<p className="settings-hint" role="status">Waiting for ZenIDE to initialize. This launcher will close after the IDE is ready.</p>}
      {error&&<p className="launcher-error" role="alert">{error}</p>}
    </section></main>
    {context&&<div className="context-menu" style={{left:context.x,top:context.y}} onClick={event=>event.stopPropagation()}><button className="menu-item" disabled={busy} onClick={()=>void pin(context.project)}><Pin size={14}/>{context.project.pinned?"Unpin":"Pin"}</button><button className="menu-item" disabled={busy} onClick={()=>void remove(context.project)}><Trash2 size={14}/>Remove from list</button><div className="menu-hint">Project files are kept.</div></div>}
  </div>;
}
export function mountLauncher(container:HTMLElement){createRoot(container).render(<AppBoundary><Launcher/></AppBoundary>);}
