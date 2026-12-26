import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

export interface Startup { launcher:boolean; project:string|null; files:string[]; error:string|null; version:string }
export interface Project { path:string; name:string; languages:string[]; pinned:boolean; last_opened:number; exists:boolean }
export interface Tool { name:string; path:string|null; action:string; url:string }
export interface Template { id:string; name:string; description:string; extension:string|null }
export interface UpdateInfo { current_version:string; channel:string; channels:string[]; version:string|null; notes:string; url:string|null; installable:boolean; message:string|null }
export interface Preferences {channel:string;automatic:boolean}
export interface Progress {downloaded:number;total:number|null;stage:string}
export const startupContext=()=>invoke<Startup>("startup_context");
export const ready=()=>invoke<void>("launcher_ready");
export const ideReady=(project:string)=>invoke<void>("ide_ready",{project});
export const ideFailed=(error:string)=>invoke<void>("ide_init_failed",{error});
export const launch=(path:string)=>invoke<void>("launch_project",{path});
export const closeProject=()=>invoke<void>("close_project");
export const projects=(query:string)=>invoke<Project[]>("launcher_projects",{query});
export const discover=()=>invoke<void>("launcher_discover_projects");
export const importLegacy=(legacy:string|null)=>invoke<void>("launcher_import_projects",{legacy});
export const pin=(path:string,pinned:boolean)=>invoke<void>("launcher_pin_project",{path,pinned});
export const remove=(path:string)=>invoke<void>("launcher_remove_project",{path});
export const templates=()=>invoke<Template[]>("project_templates");
export const tools=(language:string)=>invoke<Tool[]>("project_tools",{language});
export const toolGuide=(language:string,index:number)=>invoke<void>("open_tool_guide",{language,index});
export const create=(parent:string,name:string,language:string,git:boolean)=>invoke<string>("launcher_create_project",{parent,name,language,git});
export const clone=(url:string,parent:string,name:string)=>invoke<string>("launcher_clone_project",{url,parent,name});
export const cancelClone=()=>invoke<void>("cancel_clone");
export const preferences=(channel?:string,automatic?:boolean)=>invoke<Preferences>("update_preferences",{channel:channel??null,automatic:automatic??null});
export const check=(channel:string,force=false)=>invoke<UpdateInfo>("check_updates",{channel,force});
export const install=()=>invoke<void>("install_update");
export const progress=(handler:(progress:Progress)=>void)=>listen<Progress>("update-progress",event=>handler(event.payload));
export const cloneProgress=(handler:(progress:{received:number;total:number;stage:string})=>void)=>listen<{received:number;total:number;stage:string}>("clone-progress",event=>handler(event.payload));
