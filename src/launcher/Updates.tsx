import { useEffect,useRef,useState } from "react";
import * as api from "./api";

export function Updates({automatic=false,onAvailable}:{automatic?:boolean;onAvailable?:(available:boolean)=>void}){
  const [channel,setChannel]=useState("stable");const [auto,setAuto]=useState(true);
  const [version,setVersion]=useState("");
  const [info,setInfo]=useState<api.UpdateInfo|null>(null);const [progress,setProgress]=useState<api.Progress|null>(null);
  const [busy,setBusy]=useState(false);const [error,setError]=useState("");const initial=useRef(false);
  const check=async(value:string,force:boolean)=>{setBusy(true);setError("");try{const result=await api.check(value,force);setInfo(result);onAvailable?.(result.installable);}catch(error){setError(String(error));}finally{setBusy(false);}};
  useEffect(()=>{let live=true;let stop:(()=>void)|undefined;void api.preferences().then(prefs=>{if(!live)return;setChannel(prefs.channel);setAuto(prefs.automatic);if(automatic&&prefs.automatic&&!initial.current){initial.current=true;void check(prefs.channel,false);}}).catch(error=>{if(live)setError(String(error));});void api.progress(value=>{if(live)setProgress(value);}).then(unlisten=>{if(live)stop=unlisten;else unlisten();});return()=>{live=false;stop?.();};},[]);
  useEffect(()=>{void api.startupContext().then(context=>setVersion(context.version)).catch(()=>undefined);},[]);
  const install=async()=>{setBusy(true);setError("");try{await api.install();}catch(error){setError(String(error));}finally{setBusy(false);setProgress(null);}};
  return <div className="launcher-updates">
    <div className="launcher-update-controls"><span>{info?.current_version||version?"Version "+(info?.current_version??version):"Loading version…"}</span><select className="form-input" aria-label="Update channel" value={channel} disabled={busy} onChange={event=>{const value=event.target.value;setChannel(value);setInfo(null);void api.preferences(value).then(()=>check(value,true)).catch(error=>setError(String(error)));}}>{["stable","beta","nightly"].map(value=><option key={value} value={value} disabled={!!info&&!info.channels.includes(value)}>{value[0].toUpperCase()+value.slice(1)}</option>)}</select><button className="small-button" disabled={busy} onClick={()=>void check(channel,true)}>{busy?"Working…":"Check for updates"}</button></div>
    <label className="checkbox-label"><input type="checkbox" checked={auto} disabled={busy} onChange={event=>{const checked=event.target.checked;setAuto(checked);void api.preferences(undefined,checked).catch(error=>setError(String(error)));}}/>Check when the launcher opens</label>
    {info?.message&&<p className="settings-hint">{info.message}</p>}
    {info?.version&&<p>ZenIDE {info.version} is available.</p>}
    {info?.notes&&<details className="launcher-release-notes"><summary>Release notes</summary><pre>{info.notes}</pre></details>}
    {info?.installable&&<button className="primary-button" disabled={busy} onClick={()=>void install()}>Download and install update</button>}
    {progress&&<div role="status"><p>{progress.stage}</p><progress max={progress.total??undefined} value={progress.total?progress.downloaded:undefined}/><span className="settings-hint">{(progress.downloaded/1048576).toFixed(1)} MB{progress.total?" / "+(progress.total/1048576).toFixed(1)+" MB":""}</span></div>}
    {error&&<p className="launcher-error" role="alert">{error}</p>}
  </div>;
}
