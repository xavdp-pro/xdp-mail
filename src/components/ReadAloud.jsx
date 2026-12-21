import React,{useEffect,useRef,useState} from 'react';
import {Capacitor,registerPlugin} from '@capacitor/core';
import {Volume2,Play,Pause,Square,Download,ChevronDown,Trash2} from 'lucide-react';
import {language,tr} from '../locale.js';

const reader=Capacitor.getPlatform?.()==='android' && Capacitor.isPluginAvailable?.('ReadAloud')
  ? registerPlugin('ReadAloud') : null;
const names={fr:'Français · Siwis',en:'English · LJ Speech',es:'Español · Sharvard'};
let next=0;

// A template is inert. Never fetch resources or forward markup to the reader.
export function readText(plain,html){
  if(plain?.trim())return plain.trim();
  const t=document.createElement('template');
  t.innerHTML=html||'';
  t.content.querySelectorAll('script,style,svg,noscript,template,[hidden],[aria-hidden=true]').forEach(n=>n.remove());
  t.content.querySelectorAll('br,div,p,li,tr,h1,h2,h3').forEach(n=>n.after('\n'));
  return t.content.textContent.replace(/[ \t]+/g,' ').replace(/\s*\n\s*/g,'\n').trim();
}

export default function ReadAloud({plain,html}){
  const [lang,setLang]=useState(language);
  const [expanded,expand]=useState(false);
  const [pack,setPack]=useState(null);
  const [phase,setPhase]=useState('');
  const [error,setError]=useState('');
  const [remove,confirm]=useState(false);
  const session=useRef(null);
  const active=phase==='play'||phase==='pause';
  const busy=!!phase;
  useEffect(()=>{
    if(!reader)return;
    let valid=true;
    setPack(null);setError('');confirm(false);
    reader.status({language:lang}).then(result=>{if(valid)setPack(result);})
      .catch(()=>{if(valid)setError(tr("Voix indisponible."));});
    return ()=>{valid=false;};
  },[lang]);
  useEffect(()=>{setPhase(previous=>previous==="play"||previous==="pause"?"":previous);return ()=>{
    const id=session.current;
    session.current=null;
    if(id)reader.control({action:'stop',id}).catch(()=>{});
  };},[plain,html]);
  if(!reader)return null;
  async function manage(action){
    if(busy)return;
    setPhase(action);setError('');confirm(false);
    try{
      await reader[action]({language:lang});
      setPack(await reader.status({language:lang}));
    }catch{setError(action==='install'?tr("Téléchargement interrompu. Vérifiez le Wi-Fi et réessayez."):tr("Voix indisponible."));}
    finally{setPhase('');}
  }
  async function play(){
    if(!pack?.ready){expand(true);return;}
    if(busy || session.current)return;
    const text=readText(plain,html);
    if(!text){setError(tr("Aucun texte à lire."));return;}
    const id=String(++next);
    session.current=id;
    setPhase('play');setError('');expand(false);
    try{await reader.read({language:lang,id,text});}
    catch{if(session.current===id)setError(tr("Lecture impossible. Vérifiez la voix et la mémoire disponible."));}
    finally{if(session.current===id){session.current=null;setPhase('');}}
  }
  async function control(action){
    const id=session.current;
    if(!id)return;
    try{
      await reader.control({action,id});
      if(session.current===id && action!=='stop')setPhase(action==='pause'?'pause':'play');
    }catch{setError(tr("Voix indisponible."));}
  }
  const button='inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-3 text-sm font-semibold disabled:opacity-60';
  return <section aria-label={tr("Lecture à voix haute")} className="space-y-2">
    <div className="flex flex-wrap gap-2 items-center">
      {active ? <>
        <button type="button" className={button+' bg-indigo-700 text-white'} onClick={()=>control(phase==='pause'?'resume':'pause')}>
          {phase==='pause'?<><Play size={17}/>{tr("Reprendre")}</>:<><Pause size={17}/>{tr("Pause")}</>}
        </button>
        <button type="button" className={button+' bg-slate-100 text-slate-800'} onClick={()=>control('stop')}><Square size={16}/>{tr("Arrêter")}</button>
      </> : <>
        <button type="button" disabled={busy || !pack || !pack.memory} className={button+' bg-indigo-50 text-indigo-800'} onClick={play}><Volume2 size={18}/>{tr("Écouter")}</button>
        <button type="button" className={button+' text-slate-700'} disabled={busy} aria-expanded={expanded} onClick={()=>{expand(!expanded);confirm(false);}}>
          {lang.toUpperCase()} <ChevronDown size={16}/>
        </button>
      </>}
    </div>
    {expanded && <div className="rounded-xl bg-slate-50 p-3 space-y-2 text-sm">
      <select aria-label={tr("Voix de lecture")} disabled={busy} className="w-full min-h-11 rounded-lg bg-white border border-slate-300 px-2" value={lang} onChange={e=>setLang(e.target.value)}>
        {Object.entries(names).map(([id,name])=><option key={id} value={id}>{name}</option>)}
      </select>
      {pack && !pack.ready && <p>{tr("Téléchargez la voix une fois sur un réseau non facturé au volume. Le texte reste sur le téléphone.")}</p>}
      {pack && (!pack.ready ? phase==='install' ? <div role="status">{tr("Téléchargement de la voix…")} <button type="button" className={button} onClick={()=>reader.cancelDownload()}>{tr("Annuler")}</button></div>
        : <button type="button" disabled={busy||!pack.memory} className={button+' bg-indigo-700 text-white'} onClick={()=>manage('install')}><Download size={16}/>{tr("Télécharger la voix · {} Mo",Math.ceil(pack.bytes/1e6))}</button>
        : <div className="flex items-center justify-between flex-wrap">
          <span>{tr("Voix hors ligne prête")}</span>
          <button type="button" disabled={busy} className={button+' text-red-700'} onClick={()=>remove?manage('remove'):confirm(true)}><Trash2 size={15}/>{remove?tr("Confirmer la suppression"):tr("Supprimer la voix")}</button>
          {remove && <button type="button" className={button} onClick={()=>confirm(false)}>{tr("Annuler")}</button>}
        </div>)}
    </div>}
    {pack && !pack.memory && <p role="status" className="text-sm">{tr("Mémoire insuffisante pour la lecture.")}</p>}
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
  </section>;
}
