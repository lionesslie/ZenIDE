import { useEffect,useState } from "react";
import { openFolderDialog,homeDir } from "../api";
import * as launcher from "../launcher/api";
import { FolderOpenIcon } from "./Icons";

export function ProjectForm({initialLocation,onCreated,onBusy}:{initialLocation?:string;onCreated:(path:string)=>Promise<void>;onBusy?:(busy:boolean)=>void}){
  const [templates,setTemplates]=useState<launcher.Template[]>([]);
  const [language,setLanguage]=useState("rust");
  const [name,setName]=useState("");const [location,setLocation]=useState(initialLocation??"");
  const [git,setGit]=useState(false);const [tools,setTools]=useState<launcher.Tool[]>([]);
  const [busy,setBusy]=useState(false);const [error,setError]=useState("");const [created,setCreated]=useState<string|null>(null);
  useEffect(()=>{let live=true;void launcher.templates().then(value=>{if(live)setTemplates(value);}).catch(error=>{if(live)setError(String(error));});if(!initialLocation)void homeDir().then(value=>{if(live)setLocation(value);});return()=>{live=false;};},[initialLocation]);
  useEffect(()=>{let live=true;void launcher.tools(language).then(value=>{if(live)setTools(value);}).catch(error=>{if(live)setError(String(error));});return()=>{live=false;};},[language]);
  const submit=async()=>{if(busy)return;setBusy(true);onBusy?.(true);setError("");try{const path=created??await launcher.create(location,name.trim(),language,git);setCreated(path);await onCreated(path);}catch(error){setError(String(error));}finally{setBusy(false);onBusy?.(false);}};
  return <form className="project-form" onSubmit={event=>{event.preventDefault();void submit();}}>
    <label className="project-field">Name<input className="form-input" autoFocus value={name} required disabled={busy||!!created} placeholder="Project name" onChange={event=>setName(event.target.value)}/></label>
    <label className="project-field">Location<div className="project-location"><input className="form-input" value={location} required disabled={busy||!!created} onChange={event=>setLocation(event.target.value)}/><button type="button" className="small-button" title="Choose parent folder" disabled={busy||!!created} onClick={()=>void openFolderDialog().then(path=>{if(path)setLocation(path);}).catch(error=>setError(String(error)))}><FolderOpenIcon size={15}/></button></div></label>
    <label className="project-field">Language<select className="form-input" value={language} disabled={busy||!!created} onChange={event=>setLanguage(event.target.value)}>{templates.map(template=><option key={template.id} value={template.id}>{template.name}</option>)}</select></label>
    <p className="settings-hint">{templates.find(template=>template.id===language)?.description}</p>
    <label className="checkbox-label"><input type="checkbox" checked={git} disabled={busy||!!created} onChange={event=>setGit(event.target.checked)}/>Initialize Git repository</label>
    {tools.map((tool,index)=>!tool.path&&<div className="project-tool-missing" key={tool.name}><span><strong>{tool.name} is not installed.</strong> {tool.action} You can still create and edit this project.</span><button className="small-button" type="button" onClick={()=>void launcher.toolGuide(language,index).catch(error=>setError(String(error)))}>Install instructions</button></div>)}
    {error&&<p className="launcher-error" role="alert">{error}</p>}
    {created&&<p className="settings-hint">Project created at {created}. Opening can be retried without recreating files.</p>}
    <div className="project-form-actions"><button type="submit" className="primary-button" disabled={busy||!name.trim()||!location.trim()||templates.length===0}>{busy?"Opening project…":created?"Open Project":"Create Project"}</button></div>
  </form>;
}
