import {Mic,Square,ShieldCheck,X} from 'lucide-react';
import {tr,language} from '../locale.js';
import React,{useEffect,useState} from 'react';
import {Capacitor,registerPlugin} from '@capacitor/core';
import {draftReply} from '../ai/localAi';

let sequence=0;
const voice=Capacitor.getPlatform()==='android'?registerPlugin('OfflineVoice'):null;

function languageLabel(tag) {
  try {
    const name=new Intl.DisplayNames([language],{type:'language',languageDisplay:'standard'}).of(tag);
    return name.charAt(0).toLocaleUpperCase(language)+name.slice(1);
  } catch {
    return {fr:'Français',en:'English',es:'Español'}[language];
  }
}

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
  const [take,setTake]=useState('');
  const [speech,setSpeech]=useState(null);
  const [retry,setRetry]=useState(0);
  const [live,setLive]=useState(null);
  const [elapsed,setElapsed]=useState(0);
  const field=React.useRef(null);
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
  const listening=busy==='dictate';
  const hasText=!!intent.trim();
  const localeName=React.useMemo(()=>languageLabel(speech?.language || speech?.downloadTag || language),[speech]);
  const combined=text=>[intent,text].filter(Boolean).join(' ').trim();
  const shown=live?combined([live.text,live.partial].filter(Boolean).join(' ')):intent;
  const tooLong=!dictation && intent.length>600;
  useEffect(()=>{
    if(!listening)return;
    const start=performance.now();
    const timer=setInterval(()=>setElapsed(Math.floor((performance.now()-start)/1000)),250);
    return ()=>clearInterval(timer);
  },[listening]);
  useEffect(()=>{
    if(live && field.current)field.current.scrollTop=field.current.scrollHeight;
  },[live]);
  const voiceHint=()=>{
    if(!speech)return tr("Vérification de la dictée hors ligne…");
    if(speech.state==='pending')return tr("Installation du pack vocal en attente dans Android.");
    if(speech.state==='requested')return tr("Demande transmise à Android. Vérifiez à nouveau après le téléchargement.");
    if(speech.state==='missing' && speech.downloadTag)return tr("Android peut télécharger le pack vocal {}. Une connexion est nécessaire. Aucun texte ni audio n’est transmis.",speech.downloadTag);
    if(speech.state==='missing')return tr("Installez le pack vocal {} dans Android ou saisissez votre consigne.",language.toUpperCase());
    if(!speech.available)return tr("Dictée locale indisponible");
    if(speech.state==='unknown')return tr("Android ne confirme pas la langue hors ligne. Vous pouvez essayer ou écrire.");
    return '';
  };
  async function run(kind) {
    if(busy || recording.current)return;
    setError('');
    setBusy(kind);
    let listener,session;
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
        session={id:String(++sequence),text:''};
        recording.current=session;
        setElapsed(0);
        setLive({phase:'starting'});
        if(voice.addListener){
          listener=await voice.addListener('dictation',event=>{
            if(recording.current!==session || event.session!==session.id || session.ending)return;
            if(event.segment)session.text=[session.text,event.segment].filter(Boolean).join(' ');
            session.partial=event.partial;
            setLive({...event,text:session.text});
          });
        }
        if(recording.current!==session)return;
        if(session.ending)return;
        const {text}=await voice.listen({language,continuous:true,session:session.id});
        if(recording.current!==session)return;
        if(session.cancel)reviewTake(text);
        else setIntent(combined(text));
      }else {
        const response=await draftReply(intent,settings);
        setDraft(response);
        setPrevious(null);
        setEdited(false);
      }
    } catch(e){
      if(session && recording.current!==session)return;
      if(session?.cancel){
        reviewTake([session.text,session.partial].filter(Boolean).join(' '));
        return;
      }
      // Keep visible words editable when the speech service is interrupted.
      if(session){
        const captured=[session.text,session.partial].filter(Boolean).join(' ');
        if(captured)setIntent(combined(captured));
      }
      setError(tr(e.message));
    }
    finally{
      listener?.remove();
      if(kind==='dictate'){recording.current=null;setLive(null);}
      setBusy('');
    }
  }
  // Stop capture before asking what to do with the new words. The previous
  // text stays untouched until the user explicitly keeps this take.
  function reviewTake(text){
    if(!text?.trim())return;
    setTake(text);
    setConfirm('take');
  }
  function keepTake(){
    setIntent(combined(take));
    setTake('');
    setConfirm('');
  }
  async function finishDictation(cancel=false){
    const session=recording.current;
    if(!session || session.ending)return;
    session.ending=true;
    session.cancel=cancel;
    setLive(state=>({...state,phase:'ending'}));
    try{await voice.endDictation({session:session.id});}
    catch{if(recording.current===session)await voice.cancel();}
  }
  function back(){
    if(confirm==='take')return keepTake();
    if(confirm)return setConfirm('');
    if(busy==='dictate')return finishDictation(true);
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
  const full=voice && !confirm && draft===null;
  const phaseLabel={
    starting:tr("Ouverture du micro…"), ready:tr("Parlez maintenant…"),
    speaking:tr("Je vous écoute…"), processing:tr("Transcription…"),
    restarting:tr("Reprise du micro…"), ending:tr("Transcription…")
  }[live?.phase];
  return <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/50" role="dialog" aria-modal="true" aria-labelledby="reply-title" onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();back();}}}>
    <div className={full?'flex h-full w-full flex-col gap-3 bg-white px-5 py-4 text-slate-900 overflow-y-auto':'mx-3 w-full max-w-lg max-h-[88dvh] overflow-auto rounded-2xl bg-white p-5 space-y-4 text-slate-900'}>
      {confirm==='take' ? <div data-testid="take-review" className="space-y-4">
        <h2 id="reply-title" className="text-lg font-bold">{tr("Supprimer cette dictée ?")}</h2>
        <p className="text-sm text-slate-600">{tr("Micro coupé. Le texte précédent reste intact.")}</p>
        <p className="max-h-[35dvh] overflow-auto whitespace-pre-wrap break-words rounded-xl bg-slate-50 p-3">{take}</p>
        <div className="flex flex-wrap justify-end gap-2 text-sm font-semibold">
          <button type="button" className="min-h-11 px-3 text-red-700" onClick={()=>{setTake('');setConfirm('');}}>{tr("Supprimer la dictée")}</button>
          <button autoFocus type="button" className="min-h-11 rounded-xl bg-indigo-700 px-3 text-white" onClick={keepTake}>{tr("Garder le texte")}</button>
        </div>
      </div> : confirm ? <div data-testid="intent-discard" className="space-y-4">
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
      {full && <div className="flex min-h-11 items-center justify-between gap-2 text-sm font-medium">
        <span className="flex items-center gap-1.5 text-indigo-700"><ShieldCheck size={17}/>{tr("Dictée hors ligne")}</span>
        <span className="text-right text-slate-600">{localeName}</span>
      </div>}
      <div className="flex items-center justify-between gap-2">
      <h2 id="reply-title" className="text-xl font-bold">{dictation?tr("Dicter un paragraphe"):draft===null?tr("Que voulez-vous répondre ?"):tr("Relisez votre réponse")}</h2>
      {full && !listening && <button type="button" className="min-h-11 text-sm font-semibold text-slate-700" onClick={back}>{tr("Annuler")}</button>}
      </div>
      {!listening && !(full && hasText && dictation) && <p className="text-sm text-slate-600 kb-hide">{dictation?tr("Relisez le texte avant de l’ajouter à la fin de votre message. La dictée ne reformule rien."):tr("Seule votre consigne est transmise au modèle local. Précisez le nom et les détails utiles.")}</p>}
      <textarea ref={field} autoFocus={!full && !dictation} maxLength={dictation || tooLong?undefined:600} aria-label={dictation?tr("Texte à insérer"):tr("Votre consigne")} className={full?'w-full min-h-24 flex-1 resize-none rounded-2xl bg-slate-50 p-4 text-lg leading-relaxed focus:outline-indigo-600 disabled:opacity-100':'border rounded-xl w-full p-3'} rows={3} value={shown} placeholder={dictation?tr("Dictez ou saisissez un paragraphe."):tr("Demander à Camille si jeudi à 14h30 lui convient.")} disabled={!!busy} readOnly={draft!==null} onChange={e=>setIntent(e.target.value)}/>
      {full && <div className="flex flex-col gap-2 text-sm text-center">
        {listening ? <>
          <div className="flex items-center justify-center gap-2 text-slate-800">
            <span className="rounded-full bg-red-600 size-2.5 motion-safe:animate-pulse"/>
            <span role="status">{phaseLabel}</span>
            <span className="font-mono">{String(Math.floor(elapsed/60)).padStart(2,'0')}:{String(elapsed%60).padStart(2,'0')}</span>
          </div>
          <div className="flex gap-3">
            <button type="button" aria-label={tr("Annuler la dictée")} disabled={live?.phase==='ending'} className="flex items-center justify-center gap-1 rounded-full bg-slate-100 px-3 font-semibold" onClick={()=>finishDictation(true)}><X size={17}/>{tr("Annuler")}</button>
            <button type="button" disabled={live?.phase==='ending'} className="min-h-14 flex-1 rounded-full bg-red-700 text-white font-semibold flex items-center justify-center gap-2 disabled:opacity-60" onClick={()=>finishDictation()}><Square size={16} fill="currentColor"/>{tr("Arrêter la dictée")}</button>
          </div>
        </> : <>
          {voiceHint() && <span role="status" className="text-slate-600">{voiceHint()}</span>}
          {speech?.available && <>
            <button className={(hasText?'border border-indigo-300 text-indigo-700 min-h-12':'bg-indigo-700 text-white min-h-14')+' rounded-full font-semibold text-base flex gap-2 items-center justify-center'} type="button" disabled={!!busy} onClick={()=>run('dictate')}><Mic size={22}/>{hasText?tr("Continuer la dictée"):tr("Dicter hors ligne")}</button>
            <span className="text-xs text-slate-600 kb-hide">{hasText?tr("Relisez et corrigez le texte avant de continuer."):tr("Touchez le micro pour commencer, puis arrêtez pour relire.")}</span>
          </>}
        </>}
        {speech?.state==='missing' && speech.downloadTag && <button type="button" className="min-h-11 rounded-xl bg-indigo-700 text-white px-3 font-semibold" disabled={!!busy} onClick={()=>run('pack')}>{tr("Télécharger le pack vocal")}</button>}
        {speech && !speech.available && <button type="button" disabled={!!busy} className="text-indigo-700 font-semibold min-h-11" onClick={()=>{setError('');setRetry(n=>n+1);}}>{tr("Vérifier à nouveau")}</button>}
      </div>}
      {draft!==null && <>
        {nextIntent!==null && <p role="status" className="text-sm text-indigo-900">{tr("Vous relisez la réponse à la consigne précédente. Votre nouvelle consigne reste disponible dans cette fenêtre.")}</p>}
        <textarea aria-label={tr("Réponse à relire")} className="border rounded-xl w-full p-3" rows={7} value={draft} onChange={e=>{setEdited(true);setDraft(e.target.value);}}/>
        <p className="text-sm text-amber-900">{tr("Vérifiez les noms, dates, montants et engagements. Aucun envoi automatique.")}</p>
      </>}
      {tooLong && !listening && <p role="alert" className="text-red-700">{tr("Raccourcissez la consigne à 600 caractères avant de continuer.")}</p>}
      {error && <p role="alert" className="text-red-700">{error}</p>}
      {!listening && <div className="flex flex-wrap justify-end items-center gap-3 text-sm font-semibold">
        {!full && <button type="button" className="min-h-11" onClick={back}>{tr("Annuler")}</button>}
        {previous && <button type="button" className="min-h-11 text-indigo-700" disabled={!!busy} onClick={restore}>{previous.intent===intent?tr("Revoir ma réponse"):tr("Revoir la réponse précédente")}</button>}
        {draft!==null && <button type="button" onClick={editInstruction}>{nextIntent===null?tr("Modifier la consigne"):tr("Retrouver ma nouvelle consigne")}</button>}
        <button type="button" className="p-3 rounded-xl text-white bg-indigo-700 disabled:bg-slate-200 disabled:text-slate-600 grow" disabled={!!busy || tooLong || !(draft??intent).trim()} onClick={()=>dictation || draft!==null ? apply() : prepare()}>
          {dictation?tr("Ajouter au brouillon"):draft!==null?tr("Ouvrir le brouillon"):busy==='generate'?tr("Rédaction locale…"):tr("Préparer la réponse")}
        </button>
      </div>}
      </>}
    </div>
  </div>;
}
