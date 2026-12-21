import ReadAloud from './ReadAloud.jsx';
import {readingSize} from '../textSize.js';
import {tr} from '../locale.js';
import React, { useEffect, useMemo, useState, useRef } from 'react';
import {
  Reply,
  ReplyAll,
  Forward,
  ArrowLeft,
  Trash2,
  Archive,
  Mail,
  MailOpen,
  Paperclip,
  Download,
  ShieldAlert,
  ShieldCheck,
  Tags,
  FolderInput,
  X,
  Eye,
  Sparkles,
  Wand2,
  Loader2,
  CalendarClock,
  BadgeEuro,
  MoreVertical,
} from 'lucide-react';
import { apiFetch } from '../api';
import { analyzeEmail } from '../ai/localAi';
import { sanitizeRichHtml } from '../sanitize';

function formatFullDate(date) {
  if (!date) return '';
  return new Date(date).toLocaleString(tr("fr-FR"), { dateStyle: 'full', timeStyle: 'short' });
}

function humanSize(bytes) {
  const b = Number(bytes || 0);
  if (!b) return '';
  if (b < 1024) return tr("{} o", b);
  if (b < 1024 * 1024) return tr("{} Ko", Math.round(b / 1024));
  return tr("{} Mo", (b / (1024 * 1024)).toFixed(1));
}

function sanitizeEmailHtml(html, blockImages) {
  if (!html) return { html: '', blockedCount: 0 };
  const clean = sanitizeRichHtml(html, { allowStyle: false });
  const doc = new DOMParser().parseFromString(clean, 'text/html');
  let blockedCount = 0;

  if (blockImages) {
    doc.querySelectorAll('img').forEach((img) => {
      const src = img.getAttribute('src') || '';
      if (/^https?:/i.test(src)) {
        blockedCount += 1;
        img.removeAttribute('src');
        img.setAttribute('alt', img.getAttribute('alt') || tr("[Image distante bloquée]"));
        img.style.border = '1px dashed #cbd5e1';
        img.style.padding = '6px 10px';
        img.style.borderRadius = '6px';
        img.style.background = '#f8fafc';
        img.style.color = '#64748b';
        img.style.fontSize = '11px';
      }
    });
  } else {
    doc.querySelectorAll('img').forEach((img) => {
      img.style.maxWidth = '100%';
      img.style.height = 'auto';
    });
  }

  doc.querySelectorAll('a[href]').forEach((a) => {
    a.setAttribute('target', '_blank');
    a.setAttribute('rel', 'noopener noreferrer');
  });

  return { html: doc.body.innerHTML, blockedCount };
}

function buildIframeSrcDoc(bodyHtml, blockImages, textSize) {
  const imgSrc = blockImages ? 'data: cid:' : 'https: http: data: cid:';
  return `<!doctype html><html><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${imgSrc}; style-src 'unsafe-inline'"/><base target="_blank"/><style>
    html{margin:0;padding:0;}body{margin:0;padding:14px 16px;zoom:${readingSize(textSize) / 15};background:#ffffff;color:#0f172a;font:15px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;word-wrap:break-word;overflow-wrap:break-word;overflow-x:auto;}
    img{max-width:100%;height:auto;}
    a{color:#4f46e5;}
    blockquote{border-left:3px solid #cbd5e1;margin:8px 0;padding-left:12px;color:#475569;}
    pre{white-space:pre-wrap;font-family:inherit;}
  </style></head><body>${bodyHtml}</body></html>`;
}

function AttachmentPreviewModal({ attachment, message, mailbox, onClose }) {
  const [preview, setPreview] = useState(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    let cancelled = false;
    let objUrl = '';
    apiFetch(
      `/mail/messages/${message.uid}/attachments/${attachment.index}?mailbox=${encodeURIComponent(mailbox)}&folder=${encodeURIComponent(message.folder)}`,
      { raw: true },
    )
      .then(async (res) => {
        const blob = await res.blob();
        if (cancelled) return;
        objUrl = URL.createObjectURL(blob);
        const ct = (blob.type || attachment.contentType || '').split(';')[0].trim().toLowerCase();
        const kind = /^image\/(png|jpeg|jpg|gif|webp|bmp|svg\+xml)$/.test(ct)
          ? 'image'
          : ct === 'application/pdf'
            ? 'pdf'
            : /^text\//.test(ct)
              ? 'text'
              : 'other';
        const text = kind === 'text' ? await blob.slice(0, 512 * 1024).text() : '';
        setPreview({ url: objUrl, kind, text });
      })
      .catch((e) => {
        if (!cancelled) setErr(e.message || tr("Impossible de charger la pièce jointe"));
      });
    return () => {
      cancelled = true;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [attachment, message, mailbox]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4" onClick={onClose}>
      <div
        className="flex h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <div className="min-w-0">
            <h3 className="truncate text-sm font-bold text-slate-800">{attachment.filename}</h3>
            <p className="text-xs text-slate-400">{attachment.contentType} · {humanSize(attachment.size)}</p>
          </div>
          <div className="flex items-center gap-2">
            {preview?.url && (
              <a
                href={preview.url}
                download={attachment.filename}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                <Download size={13} /> {tr("Télécharger")}
              </a>
            )}
            <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 cursor-pointer">
              <X size={18} />
            </button>
          </div>
        </div>
        <div className="flex-1 overflow-auto bg-slate-100 p-3">
          {err ? (
            <p className="p-4 text-sm text-red-600">{err}</p>
          ) : !preview ? (
            <p className="p-4 text-sm text-slate-500">{tr("Chargement de l’aperçu…")}</p>
          ) : preview.kind === 'image' ? (
            <img src={preview.url} alt={attachment.filename} className="mx-auto max-h-full max-w-full object-contain rounded shadow" />
          ) : preview.kind === 'pdf' ? (
            <iframe title={attachment.filename} src={preview.url} className="h-full w-full rounded border-0 bg-white" />
          ) : preview.kind === 'text' ? (
            <pre className="rounded-lg bg-white p-4 text-xs text-slate-800 whitespace-pre-wrap">{preview.text}</pre>
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-2 text-slate-500">
              <Paperclip size={28} />
              <p className="text-sm">{tr("Aperçu direct non disponible pour ce format. Utilisez le bouton Télécharger.")}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function MailView(props) {
  const {message,mailbox}=props;
  // IMAP UIDs are scoped to a mailbox and folder. Flags do not change identity.
  const key=JSON.stringify([mailbox,message?.mailbox,message?.folder,message?.uid,message?.id]);
  return <MessageView key={key} {...props}/>;
}

function MessageView({
  textSize,
  message,
  loading,
  mailbox,
  folders = [],
  threadMessages = [],
  allTags = [],
  trustedSenders = [],
  onTrustSender,
  onSelectThreadMessage,
  onComposeAction,
  onToggleRead,
  onMoveMessage,
  onUpdateTags,
  onBack,
  aiSettings,
  onAiReply,
}) {
  const [allowOnceMsgId, setAllowOnceMsgId] = useState(null);
  const [showTagMenu, setShowTagMenu] = useState(false);
  const [showMoveMenu, setShowMoveMenu] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [previewAtt, setPreviewAtt] = useState(null);
  const revision = useRef(0);
  const [analysis, setAnalysis] = useState(null);
  const [analyzing, setAnalyzing] = useState(false);

  React.useLayoutEffect(() => {
    setAnalysis(null);
    setAnalyzing(false);
    return () => { revision.current++; };
  }, [message?.text,message?.html,message?.subject,message?.from_name,message?.from_address]);

  async function handleAnalyze() {
    if (!message || analyzing) return;
    const request = ++revision.current;
    setAnalyzing(true);
    try {
      const res = await analyzeEmail(message, aiSettings);
      if (request === revision.current) setAnalysis(res);
    } finally {
      if (request === revision.current) setAnalyzing(false);
    }
  }

  const senderEmail = (message?.from_address || '').trim().toLowerCase();
  const senderDomain = senderEmail.includes('@') ? `@${senderEmail.split('@')[1]}` : '';
  const PUBLIC_MAIL_DOMAINS = new Set([
    '@gmail.com', '@googlemail.com', '@outlook.com', '@hotmail.com', '@live.com',
    '@yahoo.com', '@yahoo.fr', '@icloud.com', '@me.com', '@orange.fr', '@wanadoo.fr',
    '@free.fr', '@sfr.fr', '@laposte.net', '@proton.me', '@protonmail.com',
  ]);
  const canTrustDomain = Boolean(senderDomain && !PUBLIC_MAIL_DOMAINS.has(senderDomain));
  const isTrusted = Boolean(
    senderEmail && (
      trustedSenders.includes(senderEmail)
      || (senderDomain && trustedSenders.includes(senderDomain))
    ),
  );
  const allowImagesOnce = Boolean(message?.id && allowOnceMsgId === message.id);
  const blockImages = !isTrusted && !allowImagesOnce;

  const rendered = useMemo(() => {
    if (!message) return { html: '', blockedCount: 0 };
    if (message.html) {
      return sanitizeEmailHtml(message.html, blockImages);
    }
    const escaped = String(message.text || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    return { html: `<pre>${escaped}</pre>`, blockedCount: 0 };
  }, [message, blockImages]);

  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center bg-slate-50 text-slate-400 text-sm">
        {tr("Chargement du message…")}
      </div>
    );
  }

  if (!message) {
    return (
      <div className="flex-1 hidden lg:flex flex-col items-center justify-center bg-slate-50/70 text-slate-400 gap-2">
        <Mail size={40} strokeWidth={1.1} />
        <p className="text-sm font-medium">{tr("Sélectionnez un message pour le lire")}</p>
        <p className="text-xs text-slate-400">{tr("XDP Mail · Messagerie multi-comptes")}</p>
      </div>
    );
  }

  const activeTagIds = new Set((message.tags || []).map((t) => t.id));

  async function downloadEml() {
    const res = await apiFetch(
      `/mail/messages/${message.uid}/original?mailbox=${encodeURIComponent(mailbox)}&folder=${encodeURIComponent(message.folder)}`,
      { raw: true },
    );
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `message-${message.uid}.eml`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="flex-1 min-w-0 flex flex-col h-full bg-white overflow-hidden">
      {/* Compact single-row Top Action Bar */}
      <div className="px-2 sm:px-4 h-13 border-b border-slate-200 flex items-center justify-between gap-1 bg-slate-50/70 shrink-0">
        <div className="flex items-center gap-1 min-w-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              title={tr("Retour à la liste")}
              data-testid="mobile-back-btn"
              className="lg:hidden h-11 inline-flex items-center gap-1.5 rounded-xl hover:bg-slate-200/70 px-2.5 text-sm font-semibold text-slate-700 shrink-0 cursor-pointer"
            >
              <ArrowLeft size={20} /> {tr("Retour")}
            </button>
          )}
          <div className="hidden lg:flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onComposeAction('reply', message)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 px-3 py-1.5 text-xs font-semibold text-white shadow-xs cursor-pointer"
            >
              <Reply size={14} /> {tr("Répondre")}
            </button>
            <button
              type="button"
              onClick={() => onComposeAction('replyAll', message)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 cursor-pointer"
            >
              <ReplyAll size={14} /> {tr("Tous")}
            </button>
            <button
              type="button"
              onClick={() => onComposeAction('forward', message)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 cursor-pointer"
            >
              <Forward size={14} /> {tr("Transférer")}
            </button>
            {aiSettings?.enabled !== false && (
              <>
                <button
                  type="button"
                  data-testid="ai-analyze-btn"
                  onClick={handleAnalyze}
                  disabled={analyzing}
                  className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 cursor-pointer"
                >
                  {analyzing ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                  {tr("Analyser")}
                </button>
                <button
                  type="button"
                  data-testid="ai-reply-btn"
                  onClick={() => onAiReply?.(message, 'pro')}
                  className="inline-flex items-center gap-1 rounded-lg border border-violet-200 bg-violet-50 hover:bg-violet-100 px-2.5 py-1.5 text-xs font-semibold text-violet-700 cursor-pointer"
                >
                  <Wand2 size={14} /> {tr("Répondre IA")}
                </button>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-0.5 relative shrink-0">
          <button
            type="button"
            onClick={() => onMoveMessage?.(message, '__ARCHIVE__')}
            title={tr("Archiver")}
            aria-label={tr("Archiver")}
            className="h-11 w-11 inline-flex items-center justify-center rounded-xl hover:bg-emerald-50 hover:text-emerald-700 text-slate-600 cursor-pointer"
          >
            <Archive size={19} />
          </button>

          <button
            type="button"
            onClick={() => onMoveMessage?.(message, '__TRASH__')}
            title={tr("Mettre à la corbeille")}
            aria-label={tr("Supprimer")}
            className="h-11 w-11 inline-flex items-center justify-center rounded-xl hover:bg-red-50 hover:text-red-700 text-slate-600 cursor-pointer"
          >
            <Trash2 size={19} />
          </button>

          <button
            type="button"
            onClick={() => onToggleRead?.(message)}
            title={message.read ? tr("Marquer comme non lu") : tr("Marquer comme lu")}
            aria-label={message.read ? tr("Marquer comme non lu") : tr("Marquer comme lu")}
            className="h-11 w-11 inline-flex items-center justify-center rounded-xl hover:bg-slate-200/70 text-slate-600 cursor-pointer"
          >
            {message.read ? <Mail size={19} /> : <MailOpen size={19} />}
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setShowMoreMenu((v) => !v);
                setShowTagMenu(false);
                setShowMoveMenu(false);
              }}
              title={tr("Plus d'actions")}
              aria-label={tr("Plus d'actions")}
              className="h-11 w-11 inline-flex items-center justify-center rounded-xl hover:bg-slate-200/70 text-slate-600 cursor-pointer"
            >
              <MoreVertical size={19} />
            </button>

            {showMoreMenu && (
              <div className="absolute right-0 mt-1 z-40 w-52 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl space-y-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setShowMoreMenu(false);
                    setShowTagMenu(true);
                  }}
                  className="w-full h-10 px-3 rounded-lg flex items-center gap-2.5 text-sm text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  <Tags size={16} className="text-slate-500" /> {tr("Étiquettes")}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowMoreMenu(false);
                    setShowMoveMenu(true);
                  }}
                  className="w-full h-10 px-3 rounded-lg flex items-center gap-2.5 text-sm text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  <FolderInput size={16} className="text-slate-500" /> {tr("Déplacer vers…")}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowMoreMenu(false);
                    downloadEml();
                  }}
                  className="w-full h-10 px-3 rounded-lg flex items-center gap-2.5 text-sm text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  <Download size={16} className="text-slate-500" /> {tr("Télécharger (.eml)")}
                </button>
              </div>
            )}

            {showTagMenu && (
              <div className="absolute right-0 mt-1 z-40 w-56 rounded-xl border border-slate-200 bg-white p-2 shadow-xl space-y-1">
                <div className="flex items-center justify-between px-2 py-1 border-b border-slate-100">
                  <span className="text-xs font-bold text-slate-600">{tr("Étiquettes")}</span>
                  <button type="button" onClick={() => setShowTagMenu(false)} className="p-1 text-slate-400">
                    <X size={14} />
                  </button>
                </div>
                {allTags.map((t) => {
                  const checked = activeTagIds.has(t.id);
                  return (
                    <label
                      key={t.id}
                      className="flex items-center gap-2.5 rounded-lg px-2 py-2 text-sm hover:bg-slate-50 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => {
                          const next = checked
                            ? [...activeTagIds].filter((id) => id !== t.id)
                            : [...activeTagIds, t.id];
                          onUpdateTags?.(message, next);
                        }}
                      />
                      <span className="h-3 w-3 rounded-full shrink-0" style={{ backgroundColor: t.color }} />
                      <span className="truncate text-slate-700">{t.name}</span>
                    </label>
                  );
                })}
              </div>
            )}

            {showMoveMenu && (
              <div className="absolute right-0 mt-1 z-40 w-56 max-h-64 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl">
                <div className="flex items-center justify-between px-2 py-1 border-b border-slate-100 mb-1">
                  <span className="text-xs font-bold text-slate-600">{tr("Déplacer vers")}</span>
                  <button type="button" onClick={() => setShowMoveMenu(false)} className="p-1 text-slate-400">
                    <X size={14} />
                  </button>
                </div>
                {folders
                  .filter((f) => f.path !== message.folder)
                  .map((f) => (
                    <button
                      key={f.path}
                      type="button"
                      onClick={() => {
                        setShowMoveMenu(false);
                        onMoveMessage?.(message, f.path);
                      }}
                      className="w-full h-10 text-left rounded-lg px-3 text-sm text-slate-700 hover:bg-indigo-50 hover:text-indigo-700 truncate cursor-pointer"
                    >
                      {f.name}
                    </button>
                  ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Header & Thread Panel */}
      <div className="px-4 py-3 border-b border-slate-200 space-y-2 shrink-0 max-h-[42%] overflow-y-auto [overflow-wrap:anywhere]">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h1 className="text-base font-bold text-slate-900 leading-snug min-w-0 [overflow-wrap:anywhere]">{message.subject || tr("(Sans objet)")}</h1>
          <span className="text-xs text-slate-600 shrink-0">{formatFullDate(message.date)}</span>
        </div>
        <ReadAloud plain={message.text} html={rendered.html}/>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-slate-800">{message.from_name || message.from_address}</span>
            {message.from_name && (
              <span className="text-slate-600">&lt;{message.from_address}&gt;</span>
            )}
          </div>
          {Array.isArray(message.tags) && message.tags.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {message.tags.map((t) => (
                <span
                  key={t.id}
                  style={{ backgroundColor: `${t.color}18`, color: t.color, borderColor: `${t.color}40` }}
                  className="rounded-full border px-2 py-0.5 text-[11px] font-semibold"
                >
                  {t.name}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="text-[11px] text-slate-500 flex flex-wrap gap-x-4 gap-y-1">
          {Array.isArray(message.to) && message.to.length > 0 && (
            <div>
              <span className="font-semibold text-slate-400">{tr("À :")} </span>
              {message.to.map((a) => a.name ? `${a.name} <${a.address}>` : a.address).join(', ')}
            </div>
          )}
          {Array.isArray(message.cc) && message.cc.length > 0 && (
            <div>
              <span className="font-semibold text-slate-400">{tr("Cc :")} </span>
              {message.cc.map((a) => a.name ? `${a.name} <${a.address}>` : a.address).join(', ')}
            </div>
          )}
        </div>

        {/* Thread tabs if multi-message conversation */}
        {threadMessages.length > 1 && (
          <div className="flex items-center gap-1 overflow-x-auto rounded-lg border border-slate-200 bg-slate-50 p-1">
            <span className="px-2 text-[10px] font-bold uppercase tracking-wider text-slate-400 shrink-0">
              {tr("Fil (")}{threadMessages.length})
            </span>
            {threadMessages.map((tm, i) => {
              const isCur = tm.uid === message.uid && tm.folder === message.folder;
              return (
                <button
                  key={`${tm.folder}:${tm.uid}`}
                  type="button"
                  onClick={() => onSelectThreadMessage?.(tm)}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    isCur ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-600 hover:bg-indigo-50 hover:text-indigo-700'
                  }`}
                >
                  #{threadMessages.length - i} · {tm.from_name || tm.from_address.split('@')[0]} ({new Date(tm.date).toLocaleDateString(tr("fr-FR"), { day: '2-digit', month: 'short' })})
                </button>
              );
            })}
          </div>
        )}

        {/* Local AI Analysis Card */}
        {analysis && (
          <div
            data-testid="ai-analysis-card"
            className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-3 space-y-2 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-bold text-indigo-900">
                <Sparkles size={13} className="text-indigo-600" />
                {tr("Analyse IA locale")}
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                    analysis.priority === 'urgent'
                      ? 'bg-red-100 text-red-700'
                      : analysis.priority === 'action'
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-slate-200 text-slate-700'
                  }`}
                >
                  {analysis.priority==='urgent' ? tr("Urgent") : analysis.priority==='action' ? tr("À répondre") : tr("Informatif")}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] text-slate-500">
                  {analysis.mode === 'local-llm' ? tr("LLM local") : tr("Règles locales")}
                </span>
                <button type="button" onClick={() => setAnalysis(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                  <X size={13} />
                </button>
              </div>
            </div>

            {analysis.injectionReport?.suspicious && (
              <div className="flex items-start gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] font-medium text-amber-900">
                <ShieldAlert size={13} className="text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <strong>{tr("Bouclier IA :")}</strong> {tr("tentative de manipulation neutralisée (")}
                  {analysis.injectionReport.hits.map((hit) => {
                    if(hit.id==='invisible_unicode')return tr("{} caractères invisibles supprimés",analysis.injectionReport.invisibleCharsRemoved);
                    if(hit.id==='hidden_html_blocks')return tr("{} blocs HTML masqués retirés",analysis.injectionReport.hiddenBlocksRemoved);
                    return tr(hit.label);
                  }).join(', ')}).
                </div>
              </div>
            )}

            {analysis.phishingAlerts?.length > 0 && (
              <div className="rounded-lg border border-red-300 bg-red-50 px-2.5 py-1.5 text-[11px] text-red-800 space-y-0.5">
                <div className="font-bold">{tr("Vigilance hameçonnage :")}</div>
                {analysis.phishingAlerts.map((al, i) => (
                  <div key={i}>• {al}</div>
                ))}
              </div>
            )}

            <ul className="space-y-0.5 text-slate-800">
              {analysis.summary.map((line, i) => (
                <li key={i}>• {line}</li>
              ))}
            </ul>

            {(analysis.dates.length > 0 || analysis.amounts.length > 0) && (
              <div className="flex flex-wrap gap-1.5">
                {analysis.dates.map((d) => (
                  <span key={d} className="inline-flex items-center gap-1 rounded-full bg-white border border-indigo-200 px-2 py-0.5 text-[10px] font-medium text-slate-700">
                    <CalendarClock size={10} className="text-indigo-500" /> {d}
                  </span>
                ))}
                {analysis.amounts.map((am) => (
                  <span key={am} className="inline-flex items-center gap-1 rounded-full bg-white border border-emerald-200 px-2 py-0.5 text-[10px] font-medium text-emerald-700">
                    <BadgeEuro size={10} /> {am}
                  </span>
                ))}
              </div>
            )}

            <div className="text-[11px] font-medium text-indigo-800 pt-0.5">
              {tr("Action conseillée :")} {analysis.suggestedAction}
            </div>
          </div>
        )}

        {/* Remote image shield banner */}
        {rendered.blockedCount > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            <span className="flex items-center gap-1.5">
              <ShieldAlert size={14} className="text-amber-600 shrink-0" />
              {rendered.blockedCount} <span>{tr("Images distantes bloquées")}</span>
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setAllowOnceMsgId(message.id)}
                className="font-semibold text-amber-800 underline hover:text-amber-950 cursor-pointer"
              >
                {tr("Afficher cette fois")}
              </button>
              {senderEmail && (
                <button
                  type="button"
                  onClick={() => onTrustSender?.(senderEmail)}
                  className="inline-flex items-center gap-1 rounded bg-amber-200/70 hover:bg-amber-300/70 px-2 py-0.5 font-semibold text-amber-950 cursor-pointer"
                >
                  <ShieldCheck size={12} /> {tr("Toujours autoriser")} {senderEmail}
                </button>
              )}
              {canTrustDomain && (
                <button
                  type="button"
                  onClick={() => onTrustSender?.(senderDomain)}
                  className="inline-flex items-center gap-1 rounded border border-amber-300 bg-white/80 hover:bg-amber-100 px-2 py-0.5 font-semibold text-amber-950 cursor-pointer"
                >
                  <ShieldCheck size={12} /> {tr("Tout le domaine")} {senderDomain}
                </button>
              )}
            </div>
          </div>
        )}

        {/* Attachments bar */}
        {Array.isArray(message.attachments) && message.attachments.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {message.attachments.map((att) => (
              <button
                key={att.index}
                type="button"
                onClick={() => setPreviewAtt(att)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-indigo-50 hover:border-indigo-200 px-2.5 py-1.5 text-xs text-slate-700 transition-colors cursor-pointer"
              >
                <Paperclip size={12} className="text-indigo-600 shrink-0" />
                <span className="max-w-48 truncate font-medium">{att.filename}</span>
                <span className="text-[10px] text-slate-400">{humanSize(att.size)}</span>
                <Eye size={12} className="text-slate-400" />
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Sandboxed Email Body */}
      <div className="flex-1 min-h-0 bg-white">
        <iframe
          title={tr("Contenu du message")}
          sandbox="allow-popups allow-popups-to-escape-sandbox"
          srcDoc={buildIframeSrcDoc(rendered.html, blockImages, textSize)}
          className="w-full h-full border-0"
        />
      </div>

      {/* Mobile actions wrap on narrow screens with larger text */}
      <div className="mail-actions lg:hidden px-1.5 py-1.5 border-t border-slate-200 bg-slate-50 grid grid-cols-5 gap-1 shrink-0">
        <button type="button" onClick={() => onComposeAction('reply', message)} className="h-14 min-w-0 flex flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-semibold cursor-pointer bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs">
          <Reply size={18} /> <span className="truncate max-w-full">{tr("Répondre")}</span>
        </button>
        <button type="button" onClick={() => onComposeAction('replyAll', message)} className="h-14 min-w-0 flex flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-semibold cursor-pointer border border-slate-200 bg-white text-slate-700">
          <ReplyAll size={18} /> <span className="truncate max-w-full">{tr("Tous")}</span>
        </button>
        <button type="button" onClick={() => onComposeAction('forward', message)} className="h-14 min-w-0 flex flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-semibold cursor-pointer border border-slate-200 bg-white text-slate-700">
          <Forward size={18} /> <span className="truncate max-w-full">{tr("Transférer")}</span>
        </button>
        {aiSettings?.enabled !== false ? (
          <>
            <button type="button" data-testid="ai-analyze-btn-mobile" onClick={handleAnalyze} disabled={analyzing} className="h-14 min-w-0 flex flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-semibold cursor-pointer border border-indigo-200 bg-indigo-50 text-indigo-700">
              {analyzing ? <Loader2 size={18} className="animate-spin" /> : <Sparkles size={18} />} <span className="truncate max-w-full">{tr("Analyser")}</span>
            </button>
            <button type="button" data-testid="ai-reply-btn-mobile" onClick={() => onAiReply?.(message, 'pro')} className="h-14 min-w-0 flex flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-semibold cursor-pointer border border-violet-200 bg-violet-50 text-violet-700">
              <Wand2 size={18} /> <span className="truncate max-w-full">{tr("Réponse IA")}</span>
            </button>
          </>
        ) : (
          <>
            <button type="button" onClick={() => onMoveMessage?.(message, '__ARCHIVE__')} className="h-14 min-w-0 flex flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-semibold cursor-pointer border border-slate-200 bg-white text-slate-700">
              <Archive size={18} /> <span className="truncate max-w-full">{tr("Archiver")}</span>
            </button>
            <button type="button" onClick={() => onMoveMessage?.(message, '__TRASH__')} className="h-14 min-w-0 flex flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-semibold cursor-pointer border border-slate-200 bg-white text-slate-700">
              <Trash2 size={18} /> <span className="truncate max-w-full">{tr("Supprimer")}</span>
            </button>
          </>
        )}
      </div>

      {previewAtt && (
        <AttachmentPreviewModal
          attachment={previewAtt}
          message={message}
          mailbox={mailbox}
          onClose={() => setPreviewAtt(null)}
        />
      )}
    </div>
  );
}
