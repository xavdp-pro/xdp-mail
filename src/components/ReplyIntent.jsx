import {tr} from '../locale.js';
import React,{useEffect,useState} from 'react';
import {Capacitor,registerPlugin} from '@capacitor/core';
import {draftReply} from '../ai/localAi';

const voice=Capacitor.getPlatform()==='android'?registerPlugin('OfflineVoice'):null;

export default function ReplyIntent({settings,onClose,onApply}) {
  const [intent,setIntent]=useState('');
  const [draft,setDraft]=useState(null);
  const [canSpeak,setCanSpeak]=useState(false);
  const [busy,setBusy]=useState('');
  const [error,setError]=useState('');
  useEffect(()=>{
    voice?.status().then(s=>setCanSpeak(s.available)).catch(()=>{});
    return ()=>{voice?.cancel().catch(()=>{});};
  },[]);
  async function run(kind) {
    setError('');
    setBusy(kind);
    try {
      if(kind==='dictate'){
        const {text}=await voice.listen({language:document.documentElement.lang});
        setIntent(v=>(v+' '+text).trim().slice(0,600));
      }else setDraft(await draftReply(intent,settings));
    } catch(e){setError(tr(e.message));}
    finally{setBusy('');}
  }
  function apply(){
    const el=document.createElement('div');
    el.textContent=draft.trim();
    onApply('<p>'+el.innerHTML.replace(/\r?\n/g,'<br>')+'</p>');
  }
  return <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/50 p-3" role="dialog" aria-modal="true" aria-labelledby="reply-title" onKeyDown={e=>{if(e.key==='Escape')onClose();}}>
    <div className="w-full max-w-lg max-h-full overflow-auto rounded-2xl bg-white p-5 space-y-4 text-slate-900">
      <h2 id="reply-title" className="text-lg font-bold">{draft===null?tr("Que voulez-vous répondre ?"):tr("Relisez votre réponse")}</h2>
      <p className="text-sm text-slate-600">{tr("Seule votre consigne est transmise au modèle local. Précisez le nom et les détails utiles.")}</p>
      <textarea autoFocus maxLength={600} aria-label={tr("Votre consigne")} className="border rounded-xl w-full p-3" rows={3} value={intent} placeholder={tr("Demander à Camille si jeudi à 14h30 lui convient.")} disabled={!!busy || draft!==null} onChange={e=>setIntent(e.target.value)}/>
      {canSpeak && draft===null && <button className="text-indigo-700 font-semibold" type="button" disabled={!!busy} onClick={()=>run('dictate')}>{busy==='dictate'?tr("Parlez maintenant…"):tr("Dicter hors ligne")}</button>}
      {draft!==null && <>
        <textarea aria-label={tr("Réponse à relire")} className="border rounded-xl w-full p-3" rows={7} value={draft} onChange={e=>setDraft(e.target.value)}/>
        <p className="text-sm text-amber-900">{tr("Vérifiez les noms, dates, montants et engagements. Aucun envoi automatique.")}</p>
      </>}
      {error && <p role="alert" className="text-red-700">{error}</p>}
      <div className="flex flex-wrap justify-end items-center gap-3 text-sm font-semibold">
        <button type="button" onClick={onClose}>{tr("Annuler")}</button>
        {draft!==null && <button type="button" onClick={()=>setDraft(null)}>{tr("Modifier la consigne")}</button>}
        <button type="button" className="p-3 rounded-xl text-white bg-indigo-700 disabled:opacity-50" disabled={!!busy || !(draft??intent).trim()} onClick={()=>draft===null?run('generate'):apply()}>
          {draft!==null?tr("Ouvrir le brouillon"):busy==='generate'?tr("Rédaction locale…"):tr("Préparer la réponse")}
        </button>
      </div>
    </div>
  </div>;
}
