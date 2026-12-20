import {tr,language} from '../locale.js';
import React,{useEffect,useState} from 'react';
import {Capacitor,registerPlugin} from '@capacitor/core';
import {draftReply} from '../ai/localAi';

const voice=Capacitor.getPlatform()==='android'?registerPlugin('OfflineVoice'):null;

export const hasAndroidDictation=Boolean(voice);
export const offlineVoiceStatus=async()=>voice ? voice.status({language}) : {available:false,state:'unavailable'};

export default function ReplyIntent({backRef,settings,onClose,onApply,dictation=false}) {
  const [intent,setIntent]=useState('');
  const [draft,setDraft]=useState(null);
  // Keep the last preview in memory until a replacement succeeds or the dialog closes.
  const [previous,setPrevious]=useState(null);
  const [nextIntent,setNextIntent]=useState(null);
  const [edited,setEdited]=useState(false);
  const [confirm,setConfirm]=useState('');
  const [speech,setSpeech]=useState(null);
  const [retry,setRetry]=useState(0);
  const recording=React.useRef(null);
  const [busy,setBusy]=useState('');
  const [error,setError]=useState('');
  useEffect(()=>{
    if(!voice)return;
    let active=true;
    setSpeech(null);
    offlineVoiceStatus().then(result=>{
      if(active)setSpeech(result);
    }).catch(()=>{if(active)setSpeech({available:false,state:'unavailable'});});
    return ()=>{active=false;recording.current=null;voice.cancel().catch(()=>{});};
  },[retry]);
  const voiceHint=()=>{
    if(!speech)return tr("Vérification de la dictée hors ligne…");
    if(speech.state==='pending')return tr("Installation du pack vocal en attente dans Android.");
    if(speech.state==='requested')return tr("Demande transmise à Android. Vérifiez à nouveau après le téléchargement.");
    if(speech.state==='missing' && speech.downloadTag)return tr("Android peut télécharger le pack vocal {}. Une connexion est nécessaire. Aucun texte ni audio n’est transmis.",speech.downloadTag);
    if(speech.state==='missing')return tr("Installez le pack vocal {} dans Android ou saisissez votre consigne.",language.toUpperCase());
    if(!speech.available)return tr("Dictée locale indisponible");
    if(speech.state==='unknown')return tr("Android ne confirme pas la langue hors ligne. Vous pouvez essayer ou écrire.");
    return speech.language || '';
  };
  async function run(kind) {
    setError('');
    setBusy(kind);
    try {
      if(kind==='pack'){
        try{
          await voice.requestPack({downloadTag:speech.downloadTag});
          setSpeech({state:'requested',available:false});
        }catch{
          setSpeech({state:'unavailable',available:false});
          setError(tr("Téléchargement vocal indisponible."));
        }
        return;
      }
      if(kind==='dictate'){
        const session={};
        recording.current=session;
        const {text}=await voice.listen({language});
        if(recording.current!==session)return;
        const combined=(intent+' '+text).trim();
        if(combined.length>600)throw new Error("Consigne trop longue. Texte conservé. Dictez une phrase plus courte.");
        setIntent(combined);
      }else {
        const response=await draftReply(intent,settings);
        setDraft(response);
        setPrevious(null);
        setEdited(false);
      }
    } catch(e){setError(tr(e.message));}
    finally{
      if(kind==='dictate')recording.current=null;
      setBusy('');
    }
  }
  function stopDictation(){
    recording.current=null;
    return voice.cancel().catch(()=>{});
  }
  function back(){
    if(confirm)return setConfirm('');
    if(busy==='dictate')return stopDictation();
    if(intent.trim() || draft!==null || previous)return setConfirm('discard');
    onClose();
  }
  React.useImperativeHandle(backRef,()=>({back}));
  function editInstruction(){
    setPrevious({intent,text:draft,edited});
    if(nextIntent!==null)setIntent(nextIntent);
    setNextIntent(null);
    setDraft(null);
  }
  function restore(){
    if(!previous || busy)return;
    if(previous.intent!==intent)setNextIntent(intent);
    setIntent(previous.intent);
    setError('');
    setDraft(previous.text);
    setEdited(previous.edited);
    setPrevious(null);
  }
  function prepare(){
    if(previous?.edited)return setConfirm('replace');
    return run('generate');
  }
  function apply(){
    if(dictation) return onApply(intent.trim());
    const el=document.createElement('div');
    el.textContent=draft.trim();
    onApply('<p>'+el.innerHTML.replace(/\r?\n/g,'<br>')+'</p>');
  }
  return <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/50 p-3" role="dialog" aria-modal="true" aria-labelledby="reply-title" onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();back();}}}>
    <div className="w-full max-w-lg max-h-[88dvh] overflow-auto rounded-2xl bg-white p-5 space-y-4 text-slate-900">
      {confirm ? <div data-testid="intent-discard" className="space-y-4">
        <h2 id="reply-title" className="text-lg font-bold">{confirm==='replace'?tr("Remplacer la réponse modifiée ?"):tr("Abandonner ce texte ?")}</h2>
        <p className="text-sm text-slate-700">{confirm==='replace'
          ? tr("La nouvelle réponse remplacera vos modifications si la génération réussit.")
          : tr("Le texte de cette fenêtre sera perdu. Le brouillon existant restera intact.")}</p>
        <div className="flex flex-wrap justify-end gap-3 text-sm font-semibold">
          <button autoFocus type="button" className="min-h-11 px-3 text-indigo-700" onClick={()=>setConfirm('')}>{tr("Continuer la rédaction")}</button>
          <button type="button" className="min-h-11 px-3 rounded-xl bg-red-700 text-white" onClick={()=>{
            if(confirm==='discard')return onClose();
            setConfirm('');
            run('generate');
          }}>{confirm==='replace'?tr("Remplacer la réponse"):tr("Abandonner le texte")}</button>
        </div>
      </div> : <>
      <h2 id="reply-title" className="text-lg font-bold">{dictation?tr("Dicter un paragraphe"):draft===null?tr("Que voulez-vous répondre ?"):tr("Relisez votre réponse")}</h2>
      <p className="text-sm text-slate-600">{dictation?tr("Relisez le texte avant de l’ajouter à la fin de votre message. La dictée ne reformule rien."):tr("Seule votre consigne est transmise au modèle local. Précisez le nom et les détails utiles.")}</p>
      <textarea autoFocus={!dictation} maxLength={600} aria-label={dictation?tr("Texte à insérer"):tr("Votre consigne")} className="border rounded-xl w-full p-3" rows={3} value={intent} placeholder={dictation?tr("Dictez ou saisissez un paragraphe."):tr("Demander à Camille si jeudi à 14h30 lui convient.")} disabled={!!busy} readOnly={draft!==null} onChange={e=>setIntent(e.target.value)}/>
      {voice && draft===null && <div className="flex items-center flex-wrap gap-2 text-sm">
        {speech?.available && <button className="text-indigo-700 font-semibold min-h-11" type="button" disabled={!!busy || intent.length>=600} onClick={()=>run('dictate')}>
          {busy==='dictate'?tr("Parlez maintenant…"):tr("Dicter hors ligne")}
        </button>}
        <span role="status" className="text-slate-600">{voiceHint()}</span>
        {speech?.state==='missing' && speech.downloadTag && <button type="button" className="min-h-11 rounded-xl bg-indigo-700 text-white px-3 font-semibold" disabled={!!busy} onClick={()=>run('pack')}>{tr("Télécharger le pack vocal")}</button>}
        {speech && !speech.available && <button type="button" disabled={!!busy} className="text-indigo-700 font-semibold min-h-11" onClick={()=>{setError('');setRetry(n=>n+1);}}>{tr("Vérifier à nouveau")}</button>}
        {busy==='dictate' && <button type="button" className="min-h-11 font-semibold text-red-700" onClick={stopDictation}>{tr("Arrêter la dictée")}</button>}
      </div>}
      {draft!==null && <>
        {nextIntent!==null && <p role="status" className="text-sm text-indigo-900">{tr("Vous relisez la réponse à la consigne précédente. Votre nouvelle consigne reste disponible dans cette fenêtre.")}</p>}
        <textarea aria-label={tr("Réponse à relire")} className="border rounded-xl w-full p-3" rows={7} value={draft} onChange={e=>{setEdited(true);setDraft(e.target.value);}}/>
        <p className="text-sm text-amber-900">{tr("Vérifiez les noms, dates, montants et engagements. Aucun envoi automatique.")}</p>
      </>}
      {error && <p role="alert" className="text-red-700">{error}</p>}
      <div className="flex flex-wrap justify-end items-center gap-3 text-sm font-semibold">
        <button type="button" className="min-h-11" onClick={back}>{tr("Annuler")}</button>
        {previous && <button type="button" className="min-h-11 text-indigo-700" disabled={!!busy} onClick={restore}>{previous.intent===intent?tr("Revoir ma réponse"):tr("Revoir la réponse précédente")}</button>}
        {draft!==null && <button type="button" onClick={editInstruction}>{nextIntent===null?tr("Modifier la consigne"):tr("Retrouver ma nouvelle consigne")}</button>}
        <button type="button" className="p-3 rounded-xl text-white bg-indigo-700 disabled:opacity-50" disabled={!!busy || !(draft??intent).trim()} onClick={()=>dictation || draft!==null ? apply() : prepare()}>
          {dictation?tr("Ajouter au brouillon"):draft!==null?tr("Ouvrir le brouillon"):busy==='generate'?tr("Rédaction locale…"):tr("Préparer la réponse")}
        </button>
      </div>
      </>}
    </div>
  </div>;
}
