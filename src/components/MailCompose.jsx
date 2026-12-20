import {tr, language} from '../locale.js';
import { draftBody, applyEdits } from '../ai/proofread';
import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Send,
  Paperclip,
  Bold,
  Italic,
  List,
  ListOrdered,
  FileText,
  Maximize2,
  Minimize2,
  Loader2,
  Plus,
  Trash2,
  Sparkles,
  Mic,
} from 'lucide-react';
import { apiFetch } from '../api';
import { compareWording } from '../ai/writing.js';
import { compatible, usableModel } from '../ai/models';
import { AI_MODELS, getLocalModelStatus, rewriteDraft } from '../ai/localAi';
import { escapeHtmlText, sanitizeRichHtml } from '../sanitize';
import ReplyIntent, {hasAndroidDictation} from './ReplyIntent';
import NiceSelect from './NiceSelect';
import UiDialogModal from './UiDialogModal';

function Wording({parts,text}) {
  if(!parts)return text;
  return parts.map((part,i)=>part.changed
    ? <mark key={i} className="bg-amber-200 text-slate-950 underline">{part.text}</mark>
    : part.text);
}

// Never turn the previous conversation or sender signature into reusable text.
function templateContent(html) {
  const copy=document.createElement('div');
  copy.innerHTML=sanitizeRichHtml(html || '',{allowStyle:true});
  for(const node of copy.querySelectorAll('blockquote,[data-gbs-sig]')) node.remove();
  while(copy.lastChild?.nodeName==='BR') copy.lastChild.remove();
  return copy.innerHTML;
}

function buildQuoteHtml(msg) {
  if (!msg) return '';
  const sender = msg.from_name
    ? `${escapeHtmlText(msg.from_name)} &lt;${escapeHtmlText(msg.from_address)}&gt;`
    : escapeHtmlText(msg.from_address);
  const dateStr = escapeHtmlText(msg.date ? new Date(msg.date).toLocaleString(tr("fr-FR")) : '');
  const subj = escapeHtmlText(msg.subject || '');
  const rawBody = msg.html || `<pre>${escapeHtmlText(msg.text || '')}</pre>`;
  const cleanBody = sanitizeRichHtml(rawBody, { allowStyle: false });
  return `<br/><br/><blockquote style="border-left:3px solid #cbd5e1;padding-left:12px;color:#475569;margin:8px 0">
    <p style="font-size:12px;color:#64748b;margin:0 0 6px"><strong>${tr("De :")}</strong> ${sender}<br/><strong>${tr("Date :")}</strong> ${dateStr}<br/><strong>${tr("Objet :")}</strong> ${subj}</p>
    ${cleanBody}
  </blockquote>`;
}

function fileToBase64Attachment(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reader.onabort = () => reject(reader.error || new Error('Attachment read interrupted'));
    reader.onload = () => {
      const url = String(reader.result || '');
      const comma = url.indexOf(',');
      const base64 = url.slice(comma+1);
      const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
      if (!url.slice(0,comma).endsWith(';base64') || comma<0 || base64.length%4 ||
          base64.length/4*3-padding !== file.size) {
        reject(new Error('Incomplete attachment'));
        return;
      }
      resolve({
        filename: file.name,
        contentType: file.type || 'application/octet-stream',
        size: file.size,
        base64,
      });
    };
    reader.readAsDataURL(file);
  });
}

export default function MailCompose({ backRef, context, mailboxes = [], activeMailbox, aiSettings, onClose, onSent, notify }) {
  const orig = context?.message || null;
  const mode = context?.type || 'new';
  const [fromMailbox, setFromMailbox] = useState(context?.mailbox || activeMailbox || mailboxes[0]?.email || '');
  const sourceMailbox=useRef(fromMailbox);
  const baseKey = orig ? `${fromMailbox}-${mode}-${orig.folder || 'INBOX'}-${orig.uid}` : `${fromMailbox}-new-compose`;
  // UIDs are only unique within a source account and folder.
  const draftKey=orig && fromMailbox!==sourceMailbox.current
    ? JSON.stringify([baseKey,sourceMailbox.current]) : baseKey;
  function initialTo() {
    if (mode === 'reply' || mode === 'replyAll') return orig?.from_address || '';
    return '';
  }
  const [to,setTo]=useState(initialTo);
  function initialCc() {
    if (mode !== 'replyAll' || !orig) return '';
    const all = [...(orig.to || []), ...(orig.cc || [])]
      .map((a) => a.address)
      .filter((a) => a && a.toLowerCase() !== (fromMailbox || '').toLowerCase() && a.toLowerCase() !== (orig.from_address || '').toLowerCase());
    return [...new Set(all)].join(', ');
  }
  const [cc,setCc]=useState(initialCc);
  const [bcc, setBcc] = useState('');
  const [showCcBcc, setShowCcBcc] = useState(Boolean(cc));
  function initialSubject() {
    if (!orig) return '';
    const base = orig.subject || '';
    if (mode === 'forward') return /^fwd\s*:/i.test(base) ? base : `Fwd: ${base}`;
    return /^re\s*:/i.test(base) ? base : `Re: ${base}`;
  }
  const [subject,setSubject]=useState(initialSubject);
  const filesByDraft=useRef(new Map());
  const contactSearch=useRef(0);
  const [attachments, setAttachments] = useState([]);
  const [expectedFiles,setExpectedFiles]=useState(0);
  const missingFiles=Math.max(0,expectedFiles-attachments.length);
  const readingFiles=useRef(null);
  const incoming=useRef(context?.aiDraftHtml || '');
  const [pendingReply,setPendingReply]=useState(null);
  const [pendingFiles, setPendingFiles] = useState(0);
  const [templates, setTemplates] = useState([]);
  const [showTemplates, setShowTemplates] = useState(false);
  const dictationBack=useRef(null);
  const [dictation,setDictation] = useState(null);
  const [proposal,setProposal] = useState(null);
  const [proofLanguage,setProofLanguage] = useState(language);
  const [rewriting,setRewriting] = useState(false);
  const [showAiMenu, setShowAiMenu] = useState(false);
  const [modelStatus,setModelStatus]=useState(null);
  useEffect(()=>{
    if(!showAiMenu){setModelStatus(null);return;}
    let latestRead=0;
    const refresh=async()=>{
      const request=++latestRead;
      const status=await getLocalModelStatus().catch(()=>({available:false,models:{}}));
      if(request===latestRead)setModelStatus(status);
    };
    refresh();
    const timer=setInterval(refresh,8000);
    return ()=>{latestRead++;clearInterval(timer);};
  },[showAiMenu]);
  const proofId='proofbird-'+proofLanguage;
  const proofInfo=modelStatus?.models?.[proofId];
  const transferring=Boolean(modelStatus?.activeModelId);
  const canProofread=!transferring && proofInfo?.downloaded && compatible(modelStatus,proofId);
  const writerId=transferring ? null : usableModel(modelStatus,aiSettings?.modelId);
  const writer=AI_MODELS.find(model=>model.id===writerId);
  const canRewrite=Boolean(writerId);
  const writerReason=modelStatus?.models?.[aiSettings?.modelId]?.blockedReason;
  const [headersExpanded, setHeadersExpanded] = useState(() => mode !== 'reply' && mode !== 'replyAll');
  const [contacts, setContacts] = useState([]);
  const [maximized, setMaximized] = useState(false);
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);
  const [review, setReview] = useState(null);
  const [assisted, setAssisted] = useState(Boolean(context?.aiDraftHtml));
  const [readyKey, setReadyKey] = useState(null);
  const [loadError,setLoadError]=useState(false);
  const [retryRead,setRetryRead]=useState(0);
  // Matching the old count does not prove that the same files were selected.
  const needsReview = assisted || expectedFiles > 0;
  const loading = readyKey !== draftKey || loadError || !!pendingReply;
  const [saveError,setSaveError]=useState(false);
  const [discardOpen,setDiscardOpen]=useState(false);
  const [showTplModal, setShowTplModal] = useState(false);

  const editorRef = useRef(null);
  const fileInputRef = useRef(null);

  // Flush only user changes. A pristine editor must not overwrite an existing
  // draft while its account is loading, or recreate a sent draft on teardown.
  const saveTimer=useRef(null);
  const latestSave=useRef(null);
  const saveOnRender=useRef(false);
  function cancelAutosave(){
    clearTimeout(saveTimer.current);
    saveTimer.current=null;
  }
  function flushAutosave(){
    if(saveTimer.current!==null)latestSave.current?.();
  }
  function queueAutosave(){
    if(loading || review || discardOpen || sendingRef.current)return;
    cancelAutosave();
    saveTimer.current=setTimeout(flushAutosave,400);
  }
  React.useLayoutEffect(()=>{
    latestSave.current=scheduleDraftSave;
    if(saveOnRender.current && !loading){
      saveOnRender.current=false;
      scheduleDraftSave();
    }
  });
  React.useLayoutEffect(()=>{
    const hidden=()=>{if(document.visibilityState==='hidden')flushAutosave();};
    window.addEventListener('pagehide',flushAutosave);
    document.addEventListener('visibilitychange',hidden);
    return ()=>{
      cancelAutosave();
      saveOnRender.current=false;
      readingFiles.current=null;
      window.removeEventListener('pagehide',flushAutosave);
      document.removeEventListener('visibilitychange',hidden);
    };
  },[draftKey]);

  function focusEditorStart() {
    const el = editorRef.current;
    if (!el || el.closest("[inert]")) return;
    el.focus();
    try {
      const sel = window.getSelection();
      if (sel && el.firstChild) {
        const range = document.createRange();
        range.setStart(el.firstChild, 0);
        range.collapse(true);
        sel.removeAllRanges();
        sel.addRange(range);
      }
    } catch {}
  }

  useEffect(() => {
    const box = mailboxes.find((m) => m.email === fromMailbox);
    const sigHtml = box?.signature_html ? sanitizeRichHtml(box.signature_html, { allowStyle: true }) : '';
    const sig = sigHtml ? `<br/><div data-gbs-sig="1">${sigHtml}</div>` : '';
    const quote = orig ? buildQuoteHtml(orig) : '';

    let disposed = false;
    let focusTimer;
    const cleanup = () => { disposed = true; clearTimeout(focusTimer); };
    setReview(null);
    setDictation(null);
    setSaveError(false);
    setLoadError(false);
    setDiscardOpen(false);
    setPendingReply(null);
    const cached = filesByDraft.current.get(draftKey);
    setPendingFiles(0);
    setExpectedFiles(cached?.expectedFiles ?? 0);
    setAttachments(cached?.attachments ?? []);
    setContacts([]);
    contactSearch.current++;
    // Check saved local draft first
    apiFetch(`/mail/drafts/${encodeURIComponent(draftKey)}`)
      .then((res) => {
        if (disposed) return;
        const saved=res.draft;
        const suggestion=sanitizeRichHtml(incoming.current, {allowStyle:false});
        if (!cached && Number.isSafeInteger(saved?.attachmentCount) && saved.attachmentCount>0)
          setExpectedFiles(saved.attachmentCount);
        setAssisted(saved ? saved.assisted!==false : Boolean(suggestion));
        const nextCc=saved?.cc_addr ?? initialCc();
        setTo(saved?.to_addr ?? initialTo());
        setCc(nextCc);
        setBcc(saved?.bcc_addr ?? '');
        setShowCcBcc(Boolean(nextCc || saved?.bcc_addr));
        setSubject(saved?.subject ?? initialSubject());
        if (saved?.body_html!=null) {
          if (editorRef.current) editorRef.current.innerHTML = sanitizeRichHtml(res.draft.body_html, { allowStyle: true });
        } else if (editorRef.current) {
          editorRef.current.innerHTML = (suggestion && !saved ? suggestion : '<p><br/></p>') + sig + quote;
        }
        if (saved && suggestion && editorRef.current) {
          setPendingReply({key:draftKey,html:suggestion,previous:editorRef.current.innerHTML});
        }
        saveOnRender.current=Boolean(!saved && suggestion);
        incoming.current='';
        if (mode === 'reply' || mode === 'replyAll') focusTimer = setTimeout(focusEditorStart, 120);
      })
      .catch(() => {
        if (disposed) return;
        // A temporary read error must not cause a blank draft to overwrite the saved one.
        setLoadError(true);
      }).finally(() => { if (!disposed) setReadyKey(draftKey); });

    apiFetch('/mail/templates')
      .then((r) => setTemplates(r.templates || []))
      .catch(() => {});
    return cleanup;
  }, [draftKey,retryRead]);

  // Attachments stay in memory and belong only to the draft that selected them.
  async function handleMailboxChange(nextEmail) {
    if (loading || review || rewriting || pendingFiles || sendingRef.current) return;
    if (nextEmail===fromMailbox || !(await scheduleDraftSave())) return;
    filesByDraft.current.set(draftKey,{attachments,expectedFiles});
    setFromMailbox(nextEmail);
  }

  function insertReply() {
    const el=editorRef.current;
    setPendingReply(null);
    if (!el || pendingReply?.key!==draftKey || readyKey!==draftKey || loadError ||
        el.innerHTML!==pendingReply.previous) return;
    el.insertAdjacentHTML('afterbegin',pendingReply.html);
    setAssisted(true);
    scheduleDraftSave(true,true);
  }

  function scheduleDraftSave(markAssisted = false, insertingReply = false) {
    if ((loading && !insertingReply) || sendingRef.current || review) return;
    cancelAutosave();
    const html = editorRef.current?.innerHTML || '';
    return apiFetch(`/mail/drafts/${encodeURIComponent(draftKey)}`, {
      method: 'PUT',
      body: JSON.stringify({
        // Keep only a count, including files still being read if Android stops us.
        attachmentCount: Math.max(expectedFiles,attachments.length+pendingFiles),
        assisted: assisted || markAssisted === true,
        mailbox: fromMailbox,
        to,
        cc,
        bcc,
        subject,
        html,
        inReplyTo: orig?.messageId || '',
        references: orig?.references ? `${orig.references} ${orig.messageId || ''}`.trim() : (orig?.messageId || ''),
      }),
    }).then(()=>{
      setSaveError(false);
      return true;
    },()=>{
      setSaveError(true);
      return false;
    });
  }

  async function closeDraft() {
    if (pendingFiles || rewriting || sendingRef.current || loading) return;
    if (await scheduleDraftSave()) onClose();
  }

  React.useImperativeHandle(backRef,()=>({
    flushAutosave,
    back(){
      if (pendingReply) return setPendingReply(null);
      if (loadError) return onClose();
      if (discardOpen) return setDiscardOpen(false);
      if (showTplModal) return setShowTplModal(false);
      if (dictation) return dictationBack.current?.back();
      if (proposal) return setProposal(null);
      if (review) return setReview(null);
      if (showAiMenu) return setShowAiMenu(false);
      if (showTemplates) return setShowTemplates(false);
      return closeDraft();
    }
  }));

  async function handleToSearch(val) {
    const request=++contactSearch.current;
    setTo(val);
    const lastToken = val.split(',').pop().trim();
    if (lastToken.length >= 2) {
      const res = await apiFetch(`/mail/contacts?q=${encodeURIComponent(lastToken)}`).catch(() => ({ contacts: [] }));
      if(request===contactSearch.current) setContacts(res.contacts || []);
    } else {
      setContacts([]);
    }
  }

  function execCmd(cmd) {
    editorRef.current?.focus();
    document.execCommand(cmd, false, undefined);
  }

  function applyTemplate(tpl) {
    saveOnRender.current=true;
    if (tpl.assisted!==false) setAssisted(true);
    if (tpl.subject && !subject) setSubject(tpl.subject);
    if (editorRef.current) {
      const safeTpl = templateContent(tpl.body_html);
      editorRef.current.innerHTML = `${safeTpl}${editorRef.current.innerHTML}`;
    }
    setShowTemplates(false);
  }

  async function saveCurrentAsTemplate(name) {
    if (!name) return;
    await apiFetch('/mail/templates', {
      method: 'POST',
      body: JSON.stringify({
        name,
        subject: orig ? '' : subject,
        assisted,
        body_html: templateContent(editorRef.current?.innerHTML),
      }),
    });
    const r = await apiFetch('/mail/templates');
    setTemplates(r.templates || []);
    setShowTplModal(false);
    notify?.(tr("Modèle enregistré sur cet appareil"));
  }

  async function handleFilesSelected(files) {
    if (loading || sendingRef.current || review || !files?.length) return;
    if (readingFiles.current) return notify?.(tr("Lecture des pièces jointes en cours."), 'error');
    // Match the native sender limits before allocating any base64 payloads.
    if (attachments.length+files.length>15)
      return notify?.(tr("Vous pouvez joindre au maximum 15 fichiers."), 'error');
    const selected=Array.from(files);
    if ([...attachments,...selected].reduce((total,f)=>total+f.size,0)>20_000_000)
      return notify?.(tr("La taille totale des pièces jointes dépasse 20 Mo."), 'error');
    // An obsolete read must not continue through the remaining files or affect a new draft.
    const batch={};
    readingFiles.current=batch;
    saveOnRender.current=true;
    setPendingFiles(selected.length);
    try {
      const converted=[];
      for (const file of selected) {
        converted.push(await fileToBase64Attachment(file));
        if (readingFiles.current!==batch) return;
      }
      setAttachments(prev => [...prev, ...converted]);
    } catch {
      if (readingFiles.current===batch) notify?.(tr("Impossible de joindre le fichier."), 'error');
    } finally {
      if (readingFiles.current===batch) {
        readingFiles.current=null;
        saveOnRender.current=true;
        setPendingFiles(0);
      }
    }
  }

  function currentMessage() {
    const reply = mode === 'reply' || mode === 'replyAll';
    return {
      fromMailbox, to, cc, bcc, subject, attachments,
      html: editorRef.current?.innerHTML || '',
      inReplyTo: reply ? (orig?.messageId || '') : '',
      references: reply ? [orig?.references, orig?.messageId].filter(Boolean).join(' ').trim() : '',
    };
  }

  function handleSend(e) {
    e.preventDefault();
    if (loading || pendingFiles || sendingRef.current || review || rewriting || proposal || dictation || discardOpen || showTplModal) return;
    if (!to.trim()) {
      notify?.(tr("Veuillez renseigner au moins un destinataire"), 'error');
      return;
    }
    const message = currentMessage();
    flushAutosave();
    if (needsReview) {
      const editor = editorRef.current;
      const links = [...new Set(Array.from(editor.querySelectorAll('a[href]'), a=>a.getAttribute('href'))
        .filter(href=>/^(https?:|mailto:|tel:)/i.test(href)))];
      setReview({message, links, text: editor.innerText ?? editor.textContent});
      return;
    }
    sendMessage(message);
  }

  function confirmReview() {
    if (!review || sendingRef.current) return;
    setReview(null);
    const current = currentMessage();
    if (Object.keys(current).some(key => current[key] !== review.message[key])) {
      notify?.(tr("Le brouillon a changé. Votre texte a été conservé."));
      return;
    }
    sendMessage(review.message);
  }

  async function sendMessage(message) {
    if (sendingRef.current) return;
    cancelAutosave();
    sendingRef.current = true;
    setSending(true);
    try {
      await apiFetch('/mail/send', {method:'POST', body:JSON.stringify(message)});
      await apiFetch(`/mail/drafts/${encodeURIComponent(draftKey)}`, { method: 'DELETE' }).catch(() => {});
      notify?.(tr("Message envoyé avec succès"));
      onSent?.();
      onClose();
    } catch (err) {
      notify?.(err.message || tr("Échec de l’envoi SMTP"), 'error');
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }

  async function handleAiRewrite(action) {
    setShowAiMenu(false);
    const el = editorRef.current;
    if (!el) return;
    const raw = draftBody(el).text;
    if (!raw.trim()) return notify?.(tr("Écrivez quelques mots dans le brouillon."), 'error');
    const previous = el.innerHTML;
    setRewriting(true);
    try {
      const res = await rewriteDraft(raw, action, aiSettings, proofLanguage);
      if (editorRef.current !== el || el.innerHTML !== previous) {
        notify?.(tr("Le brouillon a changé. Votre texte a été conservé."));
        return;
      }
      if (res.text === raw) {
        notify?.(res.notice || (res.rejected ? tr("La proposition modifiait trop le texte. Brouillon conservé.") : tr("Aucune modification proposée.")));
        return;
      }
      const wording=action==='fix' ? null : compareWording(raw,res.text);
      setProposal({...res,raw,previous,action,wording});
    } catch (error) { notify?.(error.message,'error'); }
    finally { setRewriting(false); }
  }

  function insertDictation(text) {
    const el=editorRef.current;
    setDictation(null);
    if (!el || !text || loading || dictation.key!==draftKey || el.innerHTML!==dictation.html) {
      return notify?.(tr("Le brouillon a changé. Texte conservé."));
    }
    const paragraph=document.createElement('p');
    text.split(/\r?\n/).forEach((line,i)=>{
      if(i) paragraph.append(document.createElement('br'));
      paragraph.append(document.createTextNode(line));
    });
    const tail=el.querySelector('[data-gbs-sig],blockquote');
    // Keep the blank separator before the signature or quoted conversation.
    const boundary=tail?.previousSibling?.nodeName==='BR' ? tail.previousSibling : tail;
    const first=el.firstChild;
    if(first?.nodeName==='P' && first.innerHTML==='<br>' && first.nextSibling===boundary)
      first.replaceWith(paragraph);
    else if(boundary) boundary.before(paragraph);
    else el.append(paragraph);
    setAssisted(true);
    scheduleDraftSave(true);
  }

  function acceptProposal() {
    const el = editorRef.current;
    setProposal(null);
    if (!el || el.innerHTML !== proposal.previous) return notify?.(tr("Le brouillon a changé. Texte conservé."));
    if (proposal.action === 'fix') {
      if (!applyEdits(draftBody(el).spans,proposal.edits)) return notify?.(tr("Mise en forme complexe. Texte conservé."));
    } else {
      const extras=[...el.querySelectorAll('[data-gbs-sig],blockquote')].filter(n=>!n.parentElement.closest('[data-gbs-sig],blockquote'));
      const body=document.createElement('p');
      body.style.whiteSpace='pre-wrap';
      body.textContent=proposal.text;
      el.replaceChildren(body,...extras);
    }
    setAssisted(true);
    scheduleDraftSave(true);
    notify?.(tr("Proposition appliquée au brouillon"));
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-white sm:items-center sm:justify-center sm:bg-slate-900/45 sm:p-4">
      <form
        onSubmit={handleSend}
        onInput={e=>{
          if(editorRef.current?.contains(e.target) || e.target.type==='text')queueAutosave();
        }}
        onBlur={() => scheduleDraftSave()}
        inert={Boolean(review || proposal || dictation || discardOpen || sending || loading)}
        className={`flex flex-col bg-white overflow-hidden transition-all w-full h-full sm:rounded-2xl sm:shadow-2xl sm:border sm:border-slate-200 ${
          maximized ? 'sm:h-[94vh]' : 'sm:max-w-3xl sm:h-[82vh]'
        }`}
      >
        {/* Top bar — Gmail-style: Back left, Attach + Send always visible top-right */}
        <div className="flex items-center justify-between gap-2 bg-slate-900 text-white px-2 sm:px-4 h-14 shrink-0">
          <div className="flex items-center gap-1 min-w-0">
            <button
              type="button"
              disabled={Boolean(pendingFiles || rewriting)}
              onClick={closeDraft}
              aria-label={tr("Fermer et enregistrer le brouillon")}
              className="h-11 w-11 inline-flex items-center justify-center rounded-xl hover:bg-slate-800 text-slate-200 shrink-0 cursor-pointer"
            >
              <ArrowLeft size={20} className="sm:hidden" />
              <X size={18} className="hidden sm:block" />
            </button>
            <span className="text-sm font-bold tracking-wide truncate">
              {mode === 'reply' ? tr("Répondre") : mode === 'replyAll' ? tr("Répondre à tous") : mode === 'forward' ? tr("Transférer") : tr("Nouveau message")}
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              disabled={Boolean(pendingFiles)}
              onClick={() => fileInputRef.current?.click()}
              aria-label={tr("Joindre un fichier")}
              title={tr("Joindre un fichier")}
              className="h-11 w-11 inline-flex items-center justify-center rounded-xl hover:bg-slate-800 text-slate-200 cursor-pointer"
            >
              <Paperclip size={18} />
            </button>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                const files = Array.from(e.currentTarget.files || []);
                // Allow reselecting a removed file, including after a failed read.
                e.currentTarget.value = '';
                handleFilesSelected(files);
              }}
            />
            <button
              type="button"
              onClick={() => setMaximized((v) => !v)}
              className="hidden sm:inline-flex h-10 w-10 items-center justify-center rounded-lg hover:bg-slate-800 text-slate-300 cursor-pointer"
              title={maximized ? tr("Réduire") : tr("Agrandir")}
            >
              {maximized ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
            </button>
            <button
              type="submit"
              disabled={Boolean(sending || loading || pendingFiles || rewriting || proposal || dictation || discardOpen || review || showTplModal)}
              data-testid="compose-send-btn"
              className="inline-flex items-center gap-1.5 h-10 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-3.5 text-sm font-semibold text-white shadow-sm disabled:opacity-50 cursor-pointer"
            >
              {sending ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
              <span>{sending ? tr("Envoi…") : needsReview ? tr("Relire") : tr("Envoyer")}</span>
            </button>
          </div>
        </div>

        {saveError && (
          <div role="alert" data-testid="draft-save-error" className="shrink-0 px-3 py-2 bg-amber-50 text-amber-950 text-sm">
            <p>{tr("Brouillon non enregistré. Vérifiez le stockage ou copiez votre texte avant de fermer.")}</p>
            <div className="flex flex-wrap gap-4 font-semibold">
              <button type="button" className="min-h-11" onClick={()=>scheduleDraftSave()}>{tr("Réessayer")}</button>
              <button type="button" className="min-h-11 text-red-800" onClick={()=>setDiscardOpen(true)}>{tr("Fermer sans enregistrer")}</button>
            </div>
          </div>
        )}

        {/* Compact collapsible envelope header on mobile */}
        {!headersExpanded ? (
          <button
            type="button"
            onClick={() => setHeadersExpanded(true)}
            className="w-full px-3.5 py-2.5 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2 text-left shrink-0 cursor-pointer"
          >
            <div className="min-w-0 flex-1">
              <div className="text-sm text-slate-800 truncate">
                <span className="font-semibold text-slate-400 mr-1.5">{tr("À :")}</span>
                {to || tr("Destinataire")}
              </div>
              <div className="text-xs text-slate-500 truncate mt-0.5">
                {subject || tr("(Sans objet)")}
              </div>
            </div>
            <ChevronDown size={18} className="text-slate-400 shrink-0" />
          </button>
        ) : (
          <div className="px-3.5 py-2 border-b border-slate-200 space-y-2 text-sm shrink max-h-[38%] overflow-y-auto">
            {mailboxes.length > 1 && (
              <div className="flex items-center gap-2">
                <span className="w-11 text-xs font-semibold text-slate-400 shrink-0">{tr("De :")}</span>
                <NiceSelect
                  value={fromMailbox}
                  onChange={handleMailboxChange}
                  className="flex-1 min-w-0"
                  testId="compose-from-select"
                  options={mailboxes.map((m) => ({
                    value: m.email,
                    label: `${m.label} <${m.email}>`,
                  }))}
                />
              </div>
            )}

            <div className="relative flex items-center gap-2">
              <span className="w-11 text-xs font-semibold text-slate-400 shrink-0">{tr("À :")}</span>
              <input
                type="text"
                value={to}
                onChange={(e) => handleToSearch(e.target.value)}
                placeholder={tr("destinataire@exemple.com")}
                className="flex-1 min-w-0 rounded-lg border border-slate-200 px-2.5 py-1.5 text-slate-800 focus:border-indigo-500 focus:outline-none"
                autoFocus={mode === 'new' || mode === 'forward'}
              />
              <button
                type="button"
                onClick={() => setShowCcBcc((v) => !v)}
                className="h-9 px-2 rounded-lg text-xs font-semibold text-indigo-600 hover:bg-indigo-50 shrink-0 cursor-pointer"
              >
                {tr("Cc/Cci")}
              </button>
              {(mode === 'reply' || mode === 'replyAll') && (
                <button
                  type="button"
                  onClick={() => setHeadersExpanded(false)}
                  aria-label={tr("Replier l'en-tête")}
                  className="h-9 w-9 inline-flex items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 shrink-0 cursor-pointer"
                >
                  <ChevronUp size={18} />
                </button>
              )}
              {contacts.length > 0 && (
                <div className="absolute left-0 right-0 top-11 z-30 rounded-xl border border-slate-200 bg-white p-1 shadow-xl">
                  {contacts.map((c) => (
                    <button
                      key={c.email}
                      type="button"
                      onClick={() => {
                        const parts = to.split(',').slice(0, -1).map((x) => x.trim()).filter(Boolean);
                        parts.push(c.email);
                        saveOnRender.current=true;
                        setTo(parts.join(', ') + ', ');
                        setContacts([]);
                      }}
                      className="w-full text-left rounded-lg px-3 py-2 text-sm hover:bg-indigo-50 flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <span className="font-medium text-slate-800 truncate">{c.name || c.email}</span>
                      <span className="text-slate-400 text-xs truncate">{c.email}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {showCcBcc && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div className="flex items-center gap-2">
                  <span className="w-11 text-xs font-semibold text-slate-400 shrink-0">{tr("Cc :")}</span>
                  <input
                    type="text"
                    value={cc}
                    onChange={(e) => setCc(e.target.value)}
                    placeholder={tr("Copie…")}
                    className="flex-1 min-w-0 rounded-lg border border-slate-200 px-2.5 py-1.5 text-slate-800 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-11 text-xs font-semibold text-slate-400 shrink-0">{tr("Cci :")}</span>
                  <input
                    type="text"
                    value={bcc}
                    onChange={(e) => setBcc(e.target.value)}
                    placeholder={tr("Copie cachée…")}
                    className="flex-1 min-w-0 rounded-lg border border-slate-200 px-2.5 py-1.5 text-slate-800 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>
            )}

            <div className="flex items-center gap-2">
              <span className="w-11 text-xs font-semibold text-slate-400 shrink-0">{tr("Objet :")}</span>
              <input
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder={tr("Objet du message")}
                className="flex-1 min-w-0 rounded-lg border border-slate-200 px-2.5 py-1.5 font-medium text-slate-900 focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>
        )}

        {/* Editable HTML Body — guaranteed main flexible area */}
        <div
          ref={editorRef}
          contentEditable
          suppressContentEditableWarning
          onPaste={(e) => {
            const html = e.clipboardData?.getData('text/html');
            if (html) {
              e.preventDefault();
              document.execCommand('insertHTML', false, sanitizeRichHtml(html, { allowStyle: false }));
            }
          }}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            if (e.dataTransfer.files?.length) {
              e.preventDefault();
              handleFilesSelected(e.dataTransfer.files);
            }
          }}
          className="flex-1 min-h-[140px] overflow-y-auto px-4 py-3 text-base leading-relaxed text-slate-800 focus:outline-none"
        />

        {/* Attachments list */}
        {pendingFiles>0 && <p role="status" className="px-3 py-2 text-sm text-indigo-800">{tr("Lecture des pièces jointes en cours.")}</p>}
        {missingFiles>0 && <p role="alert" data-testid="missing-files" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{tr("Les pièces jointes ne sont pas enregistrées dans le brouillon. Vérifiez les fichiers à joindre. Nombre manquant :")} {missingFiles}</p>}
        {attachments.length > 0 && (
          <div className="px-3 py-2 border-t border-slate-200 bg-slate-50 flex flex-wrap gap-1.5 max-h-[20%] overflow-y-auto">
            {attachments.map((a, idx) => (
              <span key={idx} className="inline-flex items-center gap-1.5 rounded-full bg-white border border-slate-200 px-2.5 py-1 text-xs text-slate-700">
                <Paperclip size={12} className="text-indigo-600 shrink-0" />
                <span className="max-w-44 truncate">{a.filename}</span>
                <button
                  type="button"
                  data-testid="remove-attachment"
                  aria-label={tr("Retirer la pièce jointe {}", a.filename)}
                  onClick={() => {
                    saveOnRender.current=true;
                    setAttachments(prev=>prev.filter((_,i)=>i!==idx));
                  }}
                  className="text-slate-400 hover:text-red-600 cursor-pointer"
                >
                  <Trash2 size={12} />
                </button>
              </span>
            ))}
          </div>
        )}

        {/* AI Rewrite inline sheet (above bottom toolbar) */}
        {showAiMenu && (
          <div className="px-3 py-2 border-t border-indigo-200 bg-indigo-50/90 flex flex-wrap items-center gap-2 shrink-0">
            <div className="flex items-center gap-1 w-full text-xs text-indigo-900" role="group" aria-label={tr("Langue de correction")}>
              <span className="mr-1">{tr("Langue de correction")}</span>
              {['fr','en','es'].map(code=><button type="button" key={code} aria-pressed={proofLanguage===code}
                className="rounded-lg px-3 h-10 font-semibold aria-pressed:bg-indigo-700 aria-pressed:text-white"
                onClick={()=>setProofLanguage(code)}>{code.toUpperCase()}</button>)}
            </div>
            {[
              ['fix', tr("Orthographe et grammaire")],
              ['rewrite', tr("Reformuler")],
              ['pro', tr("Ton professionnel")],
              ['short', tr("Plus court")],
            ].map(([action, label]) => (
              <button
                key={action}
                type="button"
                data-testid={'compose-ai-'+action}
                disabled={action==='fix' ? proofLanguage!=='fr' && !canProofread : !canRewrite}
                onClick={() => handleAiRewrite(action)}
                className="disabled:cursor-not-allowed disabled:grayscale disabled:opacity-60 h-9 px-3 rounded-lg border border-indigo-200 bg-white hover:bg-indigo-100 text-xs font-semibold text-indigo-700 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setShowAiMenu(false)}
              className="ml-auto h-9 w-9 inline-flex items-center justify-center rounded-lg text-indigo-500 hover:bg-indigo-100 shrink-0 cursor-pointer"
            >
              <X size={16} />
            </button>
            {modelStatus && (
              <div role="status" className="w-full text-xs text-slate-700 space-y-1">
                {writer && <p data-testid="compose-writer">{tr("Modèle de rédaction disponible · {}",writer.label)}</p>}
                {transferring && <p>{tr("Modèle indisponible ou occupé")}</p>}
                {!canProofread && (!transferring || proofLanguage==='fr') && <p>{proofLanguage==='fr'
                  ? tr("Correction française limitée aux règles locales.")
                  : tr("Vérifiez le correcteur {} dans Réglages → Assistant IA.",proofLanguage.toUpperCase())}
                  {proofInfo?.blockedReason && ' '+tr(proofInfo.blockedReason)}</p>}
                {!transferring && !canRewrite && <p>
                  {writerReason && writerReason!==proofInfo?.blockedReason && tr(writerReason)+" "}
                  {tr("Reformulation indisponible. Vérifiez le modèle actif dans Réglages → Assistant IA.")}
                </p>}
              </div>
            )}
          </div>
        )}

        {/* Templates inline sheet (above bottom toolbar) */}
        {showTemplates && (
          <div className="px-3 py-2 border-t border-slate-200 bg-slate-50 max-h-40 overflow-y-auto space-y-1 shrink-0">
            <div className="flex items-center justify-between pb-1">
              <span className="text-xs font-bold text-slate-600">{tr("Modèles (")}{templates.length})</span>
              <button
                type="button"
                onClick={() => {
                  setShowTemplates(false);
                  setShowTplModal(true);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-indigo-600 cursor-pointer"
              >
                <Plus size={13} /> {tr("Enregistrer")}
              </button>
            </div>
            {templates.length === 0 ? (
              <p className="text-xs text-slate-400 py-1">{tr("Aucun modèle enregistré.")}</p>
            ) : (
              templates.map((t) => (
                <div key={t.id} className="flex items-center justify-between gap-1 rounded-lg px-2 py-1.5 bg-white border border-slate-200">
                  <button
                    type="button"
                    onClick={() => applyTemplate(t)}
                    className="flex-1 min-w-0 text-left text-xs font-medium text-slate-700 truncate cursor-pointer"
                  >
                    {t.name}
                  </button>
                  <button
                    type="button"
                    title={tr("Supprimer ce modèle")}
                    onClick={async (e) => {
                      e.stopPropagation();
                      await apiFetch(`/mail/templates/${encodeURIComponent(t.id)}`, { method: 'DELETE' });
                      setTemplates((prev) => prev.filter((item) => item.id !== t.id));
                      notify?.(tr("Modèle supprimé"));
                    }}
                    className="h-8 w-8 inline-flex items-center justify-center rounded text-slate-400 hover:text-red-600 shrink-0 cursor-pointer"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))
            )}
          </div>
        )}

        {/* Single-row bottom formatting & AI bar right above the mobile keyboard */}
        <div className="px-2 py-1 border-t border-slate-200 bg-slate-50 flex items-center gap-1 overflow-x-auto no-scrollbar shrink-0">
          <button type="button" onClick={() => execCmd('bold')} className="h-11 w-11 inline-flex items-center justify-center rounded-lg hover:bg-slate-200 text-slate-700 shrink-0 cursor-pointer" title={tr("Gras")}>
            <Bold size={18} />
          </button>
          <button type="button" onClick={() => execCmd('italic')} className="h-11 w-11 inline-flex items-center justify-center rounded-lg hover:bg-slate-200 text-slate-700 shrink-0 cursor-pointer" title={tr("Italique")}>
            <Italic size={18} />
          </button>
          <button type="button" onClick={() => execCmd('insertUnorderedList')} className="h-11 w-11 inline-flex items-center justify-center rounded-lg hover:bg-slate-200 text-slate-700 shrink-0 cursor-pointer" title={tr("Liste à puces")}>
            <List size={18} />
          </button>
          <button type="button" onClick={() => execCmd('insertOrderedList')} className="h-11 w-11 inline-flex items-center justify-center rounded-lg hover:bg-slate-200 text-slate-700 shrink-0 cursor-pointer" title={tr("Liste numérotée")}>
            <ListOrdered size={18} />
          </button>
          <div className="h-5 w-px bg-slate-300 mx-1 shrink-0" />
          {hasAndroidDictation && (
            <button type="button" aria-label={tr("Dicter un paragraphe")} title={tr("Dicter un paragraphe")}
              data-testid="compose-dictate" disabled={rewriting || loading}
              className="shrink-0 h-11 w-11 inline-flex items-center justify-center rounded-lg text-indigo-700 hover:bg-indigo-50"
              onClick={()=>{
                setShowAiMenu(false);
                setShowTemplates(false);
                setDictation({key:draftKey,html:editorRef.current.innerHTML});
              }}>
              <Mic size={18}/>
            </button>
          )}
          {aiSettings?.enabled !== false && (
            <button
              type="button"
              disabled={rewriting}
              onClick={() => {
                setShowAiMenu((v) => !v);
                setShowTemplates(false);
              }}
              className={`h-10 px-3 inline-flex items-center gap-1.5 rounded-lg border text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                showAiMenu
                  ? 'border-indigo-500 bg-indigo-600 text-white'
                  : 'border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100'
              }`}
            >
              <Sparkles size={15} /> {rewriting ? tr("Analyse…") : tr("IA")}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setShowTemplates((v) => !v);
              setShowAiMenu(false);
            }}
            className={`h-10 px-3 inline-flex items-center gap-1.5 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
              showTemplates
                ? 'border-slate-400 bg-slate-200 text-slate-900'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
            }`}
          >
            <FileText size={15} /> {tr("Modèles (")}{templates.length})
          </button>
          <span className="hidden sm:inline ml-auto text-xs text-slate-400 pr-2 shrink-0">
            {tr("Brouillon enregistré localement")}
          </span>
        </div>
      </form>
      {review && (
        <div className="fixed inset-0 z-[80] bg-slate-950/50 flex items-center justify-center p-3"
          role="dialog" aria-modal="true" aria-labelledby="review-title"
          onKeyDown={e=>{if(e.key==='Escape')setReview(null);}}>
          <section className="w-full max-w-xl rounded-2xl bg-white text-slate-900 flex flex-col max-h-[90dvh]">
            <h2 id="review-title" className="px-4 pt-4 font-bold">{tr("Relire avant l’envoi")}</h2>
            <div className="overflow-auto p-4 text-sm space-y-3 break-words">
              <dl className="space-y-1">
                {[[tr("De :"),fromMailbox],[tr("À :"),to],['Cc',cc],['Bcc',bcc],[tr("Objet :"),subject]].map(([label,value])=>
                  value && <div key={label}><dt className="inline font-semibold">{label} </dt><dd className="inline">{value}</dd></div>)}
              </dl>
              {missingFiles>0 && <p role="alert" data-testid="review-missing-files" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{tr("Les pièces jointes ne sont pas enregistrées dans le brouillon. Vérifiez les fichiers à joindre. Nombre manquant :")} {missingFiles}</p>}
              {expectedFiles>0 && !missingFiles && <p role="alert" data-testid="review-recheck-files" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{tr("Vérifiez les fichiers sélectionnés. Le brouillon ne conserve pas les pièces jointes d’origine.")}</p>}
              {attachments.length>0 && <ul>{attachments.map((file,i)=><li key={i}><Paperclip className="inline" size={14}/> {file.filename}</li>)}</ul>}
              <p className="rounded-xl bg-slate-50 p-3 whitespace-pre-wrap">{review.text}</p>
              {review.links.length>0 && <div>
                <strong>{tr("Liens du message")}</strong>
                <ul>{review.links.map(link=><li className="break-all" key={link}><bdi>{link}</bdi></li>)}</ul>
              </div>}
              <p className="text-xs text-amber-900">{tr("Vérifiez les noms, dates, montants et engagements. Aucun envoi automatique.")}</p>
            </div>
            <div className="flex flex-wrap gap-2 p-3 justify-end border-t text-sm font-semibold">
              <button type="button" className="min-h-11 px-3 rounded-xl border" autoFocus onClick={()=>setReview(null)}>{tr("Modifier")}</button>
              <button type="button" className="min-h-11 px-4 rounded-xl bg-indigo-600 text-white" data-testid="confirm-reviewed-send" onClick={confirmReview}>{tr("Envoyer maintenant")}</button>
            </div>
          </section>
        </div>
      )}
      {dictation && <ReplyIntent dictation backRef={dictationBack} onClose={()=>setDictation(null)} onApply={insertDictation}/>}
      {proposal && (
        <div className="fixed inset-0 z-[80] bg-slate-950/50 flex items-center justify-center p-3" role="dialog" aria-modal="true" aria-labelledby="suggestion-title" onKeyDown={e=>{if(e.key==='Escape')setProposal(null)}}>
          <section className="w-full max-w-xl bg-white rounded-2xl shadow-xl flex flex-col max-h-[88dvh]">
            <h2 id="suggestion-title" className="p-4 font-bold text-slate-900">{proposal.action==='fix' ? tr("Orthographe et grammaire") : tr("Proposition de reformulation")}</h2>
            <div className="overflow-auto px-4 text-sm space-y-3">
              <p className="font-semibold text-slate-500">{tr("Votre texte")}</p>
              <p className="whitespace-pre-wrap break-words"><Wording parts={proposal.wording?.old} text={proposal.raw}/></p>
              <p className="font-semibold text-indigo-800">{proposal.mode==='proofbird' ? 'Proofbird · '+proposal.proofLanguage.toUpperCase() : proposal.mode==='local-llm' ? tr("Proposition de l’IA locale") : tr("Correction par règles locales")}</p>
              <p className="whitespace-pre-wrap break-words bg-indigo-50 rounded-xl p-3"><Wording parts={proposal.wording?.next} text={proposal.text}/></p>
              {proposal.wording && <p className="text-sm text-amber-900">{tr("Vérifiez les passages surlignés. Une action ou une condition peut avoir changé.")}</p>}
              {proposal.edits && <ul className="space-y-1">{proposal.edits.map(e=><li key={e.at}><del className="text-red-700">{e.from}</del> → <strong className="text-emerald-800">{e.to}</strong></li>)}</ul>}
              <p className="text-xs text-slate-600">{tr("Vérifiez le sens avant de valider. La signature et les messages cités restent inchangés.")}</p>
            </div>
            <div className="p-4 flex gap-2 justify-end text-sm font-semibold">
              <button type="button" autoFocus onClick={()=>setProposal(null)} className="min-h-11 px-3 rounded-xl border">{tr("Garder mon texte")}</button>
              <button type="button" onClick={acceptProposal} className="min-h-11 px-4 rounded-xl bg-indigo-600 text-white">{tr("Appliquer")}</button>
            </div>
          </section>
        </div>
      )}

      <UiDialogModal
        open={Boolean(pendingReply)}
        title={tr("Une réponse est déjà enregistrée")}
        message={tr("Vous pouvez ajouter la proposition au début du brouillon. Le texte et les destinataires seront conservés.")}
        cancelLabel={tr("Garder le brouillon")}
        confirmLabel={tr("Ajouter la proposition")}
        onConfirm={insertReply}
        onCancel={()=>setPendingReply(null)}
      />
      <UiDialogModal
        open={loadError}
        title={tr("Stockage local illisible.")}
        message={tr("Impossible de charger ce brouillon. Le texte enregistré reste intact.")}
        confirmLabel={tr("Réessayer")}
        onConfirm={()=>{setReadyKey(null);setLoadError(false);setRetryRead(n=>n+1);}}
        onCancel={()=>onClose()}
      />
      <UiDialogModal
        open={discardOpen}
        danger
        title={tr("Fermer sans enregistrer")}
        message={tr("Les modifications non enregistrées seront perdues.")}
        confirmLabel={tr("Fermer sans enregistrer")}
        onConfirm={()=>onClose()}
        onCancel={()=>setDiscardOpen(false)}
      />
      <UiDialogModal
        open={showTplModal}
        mode="prompt"
        title={tr("Enregistrer comme modèle")}
        message={tr("Les citations et la signature sont exclues. Pour une réponse ou un transfert, l’objet est aussi exclu.")}
        placeholder={tr("Ex : Réponse client / Devis...")}
        confirmLabel={tr("Enregistrer")}
        onConfirm={(name) => saveCurrentAsTemplate(name).catch(()=>notify?.(tr("Impossible d’enregistrer le modèle sur cet appareil."),'error'))}
        onCancel={() => setShowTplModal(false)}
      />
    </div>
  );
}
