import {sizes} from '../textSize.js';
import {tr, language, changeLanguage} from '../locale.js';
import { compatible, recommendations, usableModel, isProofreader } from '../ai/models';
import XdpPayment from './XdpPayment';
import React, { useEffect, useRef, useState } from 'react';
import llamaLicense from '../../native/LICENSE-llama.cpp?raw';
import {
  X,
  Bell,
  Sparkles,
  ShieldCheck,
  Info,
  Trash2,
  Cpu,
  Lock,
  Download,
  Wifi,
  Signal,
  CheckCircle2,
} from 'lucide-react';
import {
  AI_MODELS,
  cancelModelDownload,
  deleteLocalModel,
  verifyLocalModel,
  getLocalModelStatus,
  hasNativeModelDownloader,
  loadAiSettings,
  testModel,
  saveAiSettings,
  saveNotifSettings,
  startModelDownload,
  subscribeModelDownloadProgress,
} from '../ai/localAi';
import NiceSelect from './NiceSelect';
import UiDialogModal from './UiDialogModal';

const channel=typeof __MAIL_CHANNEL__==='undefined'?'direct':__MAIL_CHANNEL__;

function formatBytes(bytes) {
  const b = Number(bytes || 0);
  if (b <= 0) return tr("0 Mo");
  if (b >= 1024 ** 3) return tr("{} Go", (b / 1024 ** 3).toFixed(2));
  return tr("{} Mo", Math.round(b / 1024 ** 2));
}

function Switch({ checked, onChange, label, hint, testId }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      data-testid={testId}
      onClick={() => onChange(!checked)}
      className="w-full min-h-14 flex items-center justify-between gap-3 py-2 text-left cursor-pointer"
    >
      <div className="min-w-0 flex-1">
        <div className="text-sm font-semibold text-slate-800">{label}</div>
        {hint && <div className="text-xs text-slate-500 mt-0.5 leading-snug">{hint}</div>}
      </div>
      <span
        className={`relative inline-flex h-7 w-12 shrink-0 rounded-full transition-colors ${
          checked ? 'bg-indigo-600' : 'bg-slate-300'
        }`}
      >
        <span
          className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-transform ${
            checked ? 'translate-x-5' : 'translate-x-0.5'
          }`}
        />
      </span>
    </button>
  );
}

const TABS = [
  { id: 'ai', label: tr("Assistant IA"), icon: Sparkles },
  { id: 'notif', label: tr("Notifications"), icon: Bell },
  { id: 'privacy', label: tr("Confidentialité"), icon: ShieldCheck },
  { id: 'about', label: tr("À propos"), icon: Info },
];

export default function SettingsModal({
  textSize,
  onTextSizeChange,
  branding,
  mailboxes = [],
  aiSettings,
  notifSettings,
  trustedSenders = [],
  onChangeAiSettings,
  onChangeNotifSettings,
  onRemoveTrustedSender,
  onClose,
  notify,
}) {
  const [tab, setTab] = useState('ai');
  const [ai, setAi] = useState(aiSettings);
  const [notif, setNotif] = useState(notifSettings);
  const [modelStatus, setModelStatus] = useState({ available: hasNativeModelDownloader(), networkType: 'unknown', freeBytes: -1, models: {} });
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState(null);
  const [verifying,setVerifying] = useState(null);
  const recommended = recommendations(modelStatus,language);
  const proofModel = AI_MODELS.find(m=>m.id===recommended.proof);
  const usable = usableModel(modelStatus, ai.modelId);
  const [progress, setProgress] = useState(null); // { modelId, status, bytesDownloaded, totalBytes, percent, speedBps, error }
  const [pendingDownloadModel, setPendingDownloadModel] = useState(null);
  const [pendingDeleteModel, setPendingDeleteModel] = useState(null);

  const latestRead=useRef(0);
  const transferRevision=useRef(0);
  async function refreshModels() {
    const request=++latestRead.current;
    const revision=transferRevision.current;
    try {
      const st = await getLocalModelStatus();
      if (request!==latestRead.current) return;
      setModelStatus(st);
      // A reopened screen can miss progress or completion while the network stalls.
      if (revision!==transferRevision.current) return;
      const modelId=st.activeModelId;
      const info=st.models?.[modelId];
      if (!modelId || !info) {
        setProgress(prev=>prev?.starting ? prev : null);
        return;
      }
      const bytesDownloaded=info.partialBytes || 0;
      const totalBytes=info.expectedBytes;
      setProgress({
        modelId,transferId:st.transferId,status:'downloading',bytesDownloaded,totalBytes,
        percent:totalBytes ? Math.min(99,Math.floor(100*bytesDownloaded/totalBytes)) : 0,
        localOnly:Boolean(info.readyToInstall), speedBps:0,
      });
    } catch {
      if (request===latestRead.current) setModelStatus({available:false,models:{}});
    }
  }

  useEffect(() => {
    refreshModels();
    const refresh = setInterval(refreshModels, 8000);
    let disposed = false;
    let sub = null;
    subscribeModelDownloadProgress((ev) => {
      if (disposed || !ev) return;
      transferRevision.current++;
      if (ev.status === 'downloading') {
        setProgress(ev);
      } else if (ev.status === 'done') {
        setProgress(null);
        notify?.(tr("Modèle téléchargé et vérifié"));
        refreshModels();
      } else if (ev.status === 'cancelled') {
        setProgress(null);
        notify?.(tr("Téléchargement annulé"));
        refreshModels();
      } else if (ev.status === 'error') {
        setProgress(null);
        // The rejected download promise reports the error once.
        refreshModels();
      }
    }).then((h) => { if (disposed) h?.remove?.(); else sub = h; });
    return () => { disposed = true; latestRead.current++; clearInterval(refresh); sub?.remove?.(); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(()=>{
    if (!pendingDownloadModel) return;
    const id=pendingDownloadModel.id;
    if (!pendingDownloadModel.localOnly && pendingDownloadModel.networkType!==modelStatus.networkType) {
      setPendingDownloadModel(null);
      notify?.(tr("Le réseau a changé. Vérifiez la connexion et reprenez le téléchargement."));
      return;
    }
    if (!compatible(modelStatus,id) || modelStatus.models[id].downloaded || modelStatus.activeModelId) {
      setPendingDownloadModel(null);
      notify?.(tr(modelStatus.models?.[id]?.blockedReason || "La disponibilité du modèle a changé. Vérifiez la liste."));
    }
  },[pendingDownloadModel,modelStatus,notify]);

  function requestInstall(model) {
    setPendingDownloadModel({...model,networkType:modelStatus.networkType,localOnly:Boolean(modelStatus.models[model.id]?.readyToInstall)});
  }

  async function handleConfirmDownload() {
    const model = pendingDownloadModel;
    if (!model || !compatible(modelStatus,model.id)) return;
    setPendingDownloadModel(null);
    const allowCellular = Boolean(ai.allowCellularDownload) || model.networkType === 'cellular';
    const {partialBytes = 0, expectedBytes} = modelStatus.models[model.id];
    transferRevision.current++;
    setProgress({
      starting:true,
      modelId: model.id,
      status: 'downloading',
      localOnly: model.localOnly,
      bytesDownloaded: partialBytes,
      totalBytes: expectedBytes,
      percent: Math.min(99, Math.floor(100 * partialBytes / expectedBytes)),
      speedBps: 0,
    });
    try {
      await startModelDownload(model.id, { allowCellular, localOnly:model.localOnly, confirmedNetwork:model.networkType });
      setProgress(null);
      if(!isProofreader(model.id)) updateAi({modelId:model.id});
      await refreshModels();
    } catch (err) {
      setProgress(null);
      refreshModels();
      if (String(err?.message || '').includes('CELLULAR_BLOCKED')) {
        notify?.(tr("Téléchargement bloqué en données mobiles — activez l’option 4G/5G ci-dessous."), 'error');
      } else {
        if (err?.message !== "Téléchargement annulé") notify?.(tr(err?.message || "Téléchargement impossible"), 'error');
      }
    }
  }

  async function handleVerify(id) {
    if (testing || progress || modelStatus.activeModelId) return;
    setVerifying(id);
    setTesting(true);
    setResult(null);
    try {
      const verified=await verifyLocalModel(id);
      if (!verified) notify?.(tr("Fichier endommagé. Téléchargez-le à nouveau."),'error');
    } catch (error) {
      notify?.(tr(error?.message || "Impossible de vérifier le fichier du modèle."),'error');
    } finally {
      await refreshModels();
      setVerifying(null);
      setTesting(false);
    }
  }

  async function handleConfirmDeleteModel() {
    const model = pendingDeleteModel;
    if (!model) return;
    setPendingDeleteModel(null);
    try {
      const deleted = await deleteLocalModel(model.id);
      if (!deleted?.ok) throw new Error(tr("Suppression impossible"));
      notify?.(tr("Modèle {} supprimé", model.label));
      await refreshModels();
    } catch (err) {
      notify?.(tr(err?.message || "Suppression impossible"), 'error');
      await refreshModels();
    }
  }

  function updateAi(patch) {
    const next = saveAiSettings({ ...loadAiSettings(), ...patch });
    setAi(next);
    onChangeAiSettings?.(next);
  }

  function updateNotif(patch) {
    const next = saveNotifSettings({ ...notif, ...patch });
    setNotif(next);
    onChangeNotifSettings?.(next);
  }

  function toggleMailboxNotif(email) {
    const cur = notif.perMailbox?.[email] !== false;
    updateNotif({
      perMailbox: { ...(notif.perMailbox || {}), [email]: !cur },
    });
  }

  const brandName = branding?.brandName || 'XDP Mail';
  const brandColor = branding?.brandColor || '#4f46e5';

  return (
    <div
      className="fixed inset-0 z-50 flex items-stretch sm:items-center justify-center bg-slate-900/50 sm:p-4"
      onClick={onClose}
    >
      <div
        data-testid="settings-modal"
        className="flex h-full sm:h-auto sm:max-h-[90vh] w-full sm:max-w-3xl flex-col overflow-hidden sm:rounded-2xl bg-white shadow-2xl sm:border border-slate-200"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 bg-slate-50 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles size={17} style={{ color: brandColor }} />
            <h2 className="truncate text-sm font-bold text-slate-900">{tr("Réglages ·")} {brandName}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-200 cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex items-center justify-between px-4 py-1 text-xs border-b border-slate-100"><span>{tr("Langue")}</span><div>{["fr","en","es"].map(code=><button type="button" key={code} disabled={Boolean(progress)} aria-pressed={language===code} className="rounded-lg px-3 py-2 font-bold aria-pressed:bg-indigo-700 aria-pressed:text-white" onClick={()=>changeLanguage(code)}>{code.toUpperCase()}</button>)}</div></div>
        <fieldset className="shrink-0 border-b border-slate-200 px-4 pb-2 pt-1">
          <legend className="text-sm font-semibold text-slate-800 pt-2">{tr("Taille du texte")}</legend>
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1">
            {sizes.map((size) => (
              <button key={size} type="button" aria-pressed={textSize === size}
                data-testid={`text-size-${size}`} onClick={() => onTextSizeChange(size)}
                className="min-h-11 rounded-lg text-xs font-semibold text-slate-700 aria-pressed:bg-indigo-700 aria-pressed:text-white">
                {{small: tr("Petit"), medium: tr("Moyen"), large: tr("Grand")}[size]}
              </button>
            ))}
          </div>
          <p aria-live="polite" className="pt-1 text-base text-slate-700">{tr("Aperçu du message")}</p>
        </fieldset>
        {/* Horizontal tabs (mobile-friendly) */}
        <div className="flex items-center gap-1 overflow-x-auto border-b border-slate-200 bg-white px-3 py-2 shrink-0">
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                data-testid={`settings-tab-${t.id}`}
                onClick={() => setTab(t.id)}
                className={`shrink-0 inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  active ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Icon size={13} />
                {t.label}
              </button>
            );
          })}
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {tab === 'ai' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-3 flex items-start gap-2.5 text-xs text-indigo-900">
                <Cpu size={16} className="text-indigo-600 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold">{tr("IA 100 % locale · zéro serveur externe")}</div>
                  <p className="text-[11px] text-indigo-800/90 mt-0.5">
                    {tr("L’IA traite vos messages sur cet appareil. Sans modèle compatible, les règles locales restent disponibles. Vérifiez les noms, dates et engagements avant tout envoi.")}
                  </p>
                </div>
              </div>

              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 px-3.5 py-1">
                <Switch
                  checked={ai.enabled}
                  onChange={(v) => updateAi({ enabled: v })}
                  label={tr("Activer l’assistant IA local")}
                  hint={tr("Affiche Analyser, Répondre IA, Briefing du matin et la barre de reformulation.")}
                  testId="ai-enabled-toggle"
                />
                <Switch
                  checked={ai.promptShieldEnabled}
                  onChange={(v) => updateAi({ promptShieldEnabled: v })}
                  label={tr("Protection contre les instructions cachées")}
                  hint={tr("Supprime texte caché, commentaires HTML et caractères Unicode invisibles avant toute lecture IA.")}
                  testId="ai-shield-toggle"
                />
                <Switch
                  checked={ai.antiPhishingEnabled}
                  onChange={(v) => updateAi({ antiPhishingEnabled: v })}
                  label={tr("Détecteur anti-phishing local")}
                  hint={tr("Signale les expéditeurs usurpés, liens raccourcis/IP et fausses urgences.")}
                />
                <Switch
                  checked={ai.autoBriefingEnabled}
                  onChange={(v) => updateAi({ autoBriefingEnabled: v })}
                  label={tr("Briefing du matin")}
                  hint={tr("Classe les messages non lus en Urgent, À répondre, Info et Newsletters.")}
                />
                <Switch
                  checked={Boolean(ai.allowCellularDownload)}
                  onChange={(v) => updateAi({ allowCellularDownload: v })}
                  label={tr("Autoriser le téléchargement en 4G/5G")}
                  hint={tr("Wi-Fi recommandé. Utile si vous avez un forfait data large ou illimité (Orange, Free…).")}
                  testId="ai-cellular-toggle"
                />
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-bold text-slate-800">{tr("Modèle local embarqué")}</div>
                  <div className="flex items-center gap-2 text-[11px] text-slate-500">
                    {modelStatus.networkType === 'wifi' && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-emerald-700 font-medium">
                        <Wifi size={11} /> {tr("Wi-Fi")}
                      </span>
                    )}
                    {modelStatus.networkType === 'cellular' && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-amber-800 font-medium">
                        <Signal size={11} /> {tr("Données mobiles")}
                      </span>
                    )}
                    {modelStatus.networkType === 'metered' && (
                      <span className="text-amber-800">{tr("Réseau limité · Ce téléchargement peut consommer votre forfait.")}</span>
                    )}
                    {modelStatus.freeBytes > 0 && (
                      <span>{tr("Espace libre : {}.", formatBytes(modelStatus.freeBytes))}</span>
                    )}
                  </div>
                </div>

                {/* Hardware-adapted model recommendation card */}
                {modelStatus.totalRamBytes > 0 && <div className="text-xs text-slate-600">{tr("RAM détectée ·")} {(modelStatus.totalRamBytes/1e9).toFixed(1)} {tr("Go au total ·")} {(modelStatus.usableRamBytes/1e9).toFixed(1)} {tr("Go utilisables")}</div>}
                {proofModel && (
                  <div data-testid="recommended-proof-card" className="rounded-xl border border-indigo-200 bg-indigo-50 p-3 text-xs text-indigo-950 space-y-2">
                    <div className="font-bold">{tr("Correction recommandée")} · {proofModel.label}</div>
                    <p>{tr("Corrigez les fautes sans reformuler. La langue peut être changée dans le brouillon.")}</p>
                    {modelStatus.models[proofModel.id].downloaded
                      ? <p className="font-semibold">{tr("Correcteur installé")}</p>
                      : <button type="button" disabled={Boolean(progress || modelStatus.activeModelId || testing)}
                          data-testid="download-recommended-proof" onClick={()=>requestInstall(proofModel)}
                          className="w-full rounded-xl bg-indigo-700 text-white font-semibold h-11 disabled:bg-slate-400">
                          {modelStatus.models[proofModel.id].readyToInstall ? tr("Vérifier et installer") : modelStatus.models[proofModel.id].integrity==='damaged' ? tr("Télécharger à nouveau ({})",proofModel.sizeLabel) : modelStatus.models[proofModel.id].partialBytes ? tr("Reprendre le téléchargement") : tr("Télécharger ({})",proofModel.sizeLabel)}
                        </button>}
                  </div>
                )}
                {(() => {
                  const recModel = AI_MODELS.find(x => x.id === recommended.writer);
                  if (!recModel) return (
                    <div className="rounded-xl bg-slate-100 p-3 text-xs text-slate-700" role="status">
                      <strong>{tr("Aucun modèle de rédaction disponible pour le moment.")}</strong>
                      <p>{tr("Les règles locales restent disponibles. Consultez le détail sous chaque modèle.")}</p>
                      <button type="button" className="underline py-2" onClick={refreshModels}>{tr("Vérifier à nouveau")}</button>
                    </div>
                  );
                  const recInfo = modelStatus.models[recModel.id];
                  const recInstalled = Boolean(recInfo.downloaded);
                  const ramGb = modelStatus.totalRamBytes > 0 ? (modelStatus.totalRamBytes / 1e9).toFixed(1) : null;
                  return (
                    <div
                      data-testid="recommended-model-card"
                      className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 space-y-2 text-xs text-emerald-950"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-bold text-emerald-900">
                            {tr("★ Modèle adapté à cet appareil :")} {recModel.label} ({recModel.sizeLabel})
                          </div>
                          <p className="text-[11px] text-emerald-800 mt-0.5">
                            {ramGb
                              ? (tr("Détecté : {} · {} Go RAM{}.", modelStatus.deviceModel || 'Android', ramGb, modelStatus.cpuCores ? ' '+tr('· {} cœurs',modelStatus.cpuCores) : '') + " ")
                              : ''}
                            {recModel.ramAdvice}
                            {recInfo.lowMemory && <span className="block font-semibold">{tr("Mode mémoire réduite · La rédaction peut prendre plus de temps.")}</span>}
                          </p>
                        </div>
                      </div>
                      {!recInstalled && !progress && !testing && !modelStatus.activeModelId && (
                        <button
                          type="button"
                          data-testid="download-recommended-btn"
                          onClick={() => {
                            if (!modelStatus.available) {
                              notify?.(tr("Téléchargement natif disponible uniquement dans l’application Android."), 'error');
                              return;
                            }
                            requestInstall(recModel);
                          }}
                          className="w-full h-11 inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-3 text-xs font-bold text-white shadow-xs cursor-pointer"
                        >
                          <Download size={14} /> {recInfo.readyToInstall ? tr("Vérifier et installer") : recInfo.integrity==='damaged' ? tr("Télécharger à nouveau ({})",recModel.sizeLabel) : recInfo.partialBytes ? tr("Reprendre le téléchargement") : tr("Télécharger le modèle adapté (") + recModel.sizeLabel + ")"}
                        </button>
                      )}
                      {recInstalled && (
                        <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-800">
                          <CheckCircle2 size={14} /> {tr("Modèle recommandé installé (")}{formatBytes(recInfo.bytes)})
                        </div>
                      )}
                    </div>
                  );
                })()}

                {usable && ai.enabled && <div className="space-y-2 text-xs">
                  <button type="button" disabled={testing || Boolean(progress) || Boolean(modelStatus.activeModelId)}
                    className="rounded-xl border border-indigo-300 text-indigo-800 py-3 px-4 font-bold disabled:opacity-60"
                    onClick={async () => {
                      setTesting(true);
                      setResult(null);
                      try { setResult({id:usable,text:await testModel(usable)}); }
                      catch (error) { setResult({id:usable,text:tr(error.message || "Échec du test")}); }
                      finally { setTesting(false); refreshModels(); }
                    }}>{testing && !verifying ? tr("Génération locale en cours…") : tr("Tester le modèle actif")}</button>
                  <p role="status">{result?.id === usable ? result.text : tr("Test de correction sur un exemple fictif, sans lire vos e-mails.")}</p>
                </div>}
                {/* Disclaimer banner */}
                <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2 text-[11px] text-amber-900">
                  <strong>{tr("Information téléchargement :")}</strong> {tr("le modèle IA pèse entre")} <strong>{tr("420 Mo et 1,12 Go")}</strong> {tr("(téléchargé une seule fois, ensuite 100 % hors ligne). Le Wi-Fi est recommandé, mais vous pouvez autoriser le téléchargement en 4G/5G si votre forfait mobile le permet.")}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {AI_MODELS.map((m) => {
                    const selected = usable === m.id && ai.enabled;
                    const isRecommended = recommended.writer === m.id || recommended.proof === m.id;
                    const info = modelStatus.models?.[m.id] || {};
                    const isDownloading = progress?.modelId === m.id && progress?.status === 'downloading';
                    const isInstalled = Boolean(info.downloaded);
                    const damaged = info.integrity==='damaged';
                    const busy = Boolean(testing || progress || modelStatus.activeModelId);
                    const reason = compatible(modelStatus,m.id) ? "" : info.blockedReason || tr("Compatibilité non vérifiée");
                    return (
                      <div
                        key={m.id}
                        data-testid={`model-card-${m.id}`}
                        className={`rounded-xl border p-3 space-y-2 transition-all ${
                          reason ? 'bg-slate-100 grayscale border-slate-200' : selected
                            ? 'border-indigo-500 bg-indigo-50/70 ring-1 ring-indigo-500/30'
                            : 'border-slate-200 bg-white'
                        }`}
                      >
                        <button
                          type="button"
                          disabled={Boolean(reason) || !isInstalled || isProofreader(m.id)}
                          onClick={() => {
                            updateAi({ modelId: m.id });
                            notify?.(tr("Modèle actif sélectionné : {}", m.label));
                          }}
                          className="w-full text-left cursor-pointer disabled:cursor-default disabled:text-slate-500"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-slate-900">{m.label}</span>
                            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 shrink-0">
                              {m.sizeLabel}
                            </span>
                          </div>
                          {isRecommended && (
                            <span className="inline-flex items-center rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800 mt-1">
                              {tr("★ Recommandé pour cet appareil")}
                            </span>
                          )}
                          <p className="text-[11px] text-slate-500 mt-1">{m.ramAdvice}</p>
                          {info.lowMemory && !reason && <p className="text-xs font-medium text-slate-700">{tr("Mode mémoire réduite · La rédaction peut prendre plus de temps.")}</p>}
                          {reason && <p className="text-xs font-semibold text-slate-700 mt-1">{tr(reason)}</p>}
                          {selected && <p className="text-xs font-bold text-indigo-700">{tr("Modèle actif")}</p>}
                          {!isProofreader(m.id) && isInstalled && !selected && !reason && <p className="text-xs text-indigo-700">{tr("Sélectionner ce modèle")}</p>}
                          <p className="text-[10px] text-slate-400 mt-0.5">{tr("Licence :")} {m.license}</p>
                        </button>

                        {isProofreader(m.id) && ai.enabled && isInstalled && !reason && <div className="text-xs text-indigo-800">
                          <button type="button" className="py-2 font-semibold" disabled={testing || Boolean(progress) || Boolean(modelStatus.activeModelId)} onClick={async ()=>{
                            setTesting(true);
                            try { setResult({id:m.id,text:await testModel(m.id)}); }
                            catch(error){setResult({id:m.id,text:tr(error.message || "Échec du test")});}
                            finally {setTesting(false);refreshModels();}
                          }}>{tr("Tester la correction automatique")}</button>
                          <p role="status">{result?.id===m.id && result.text}</p>
                        </div>}
                        {isDownloading && progress.localOnly && <p role="status">{tr("Vérification en cours…")}</p>}
                        {isDownloading && !progress.localOnly && (
                          <div className="space-y-1.5 pt-1" data-testid="model-download-progress">
                            <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
                              <div
                                className="h-full rounded-full bg-indigo-600 transition-all duration-150"
                                style={{ width: `${Math.max(2, progress.percent || 0)}%` }}
                              />
                            </div>
                            <div className="flex items-center justify-between text-[10px] font-medium text-slate-600 tabular-nums">
                              <span>
                                {progress.percent || 0}% · {formatBytes(progress.bytesDownloaded)} / {formatBytes(progress.totalBytes)}
                              </span>
                              <span>
                                {progress.speedBps > 0 ? tr("{} Mo/s", (progress.speedBps / (1024 * 1024)).toFixed(1)) : tr("Connexion…")}
                              </span>
                            </div>
                            <button
                              type="button"
                              disabled={!progress.transferId}
                              onClick={async () => {
                                try { await cancelModelDownload(m.id,progress.transferId); }
                                catch (error) { notify?.(tr(error.message || "Modèle indisponible ou occupé"),'error'); }
                                finally { await refreshModels(); }
                              }}
                              className="w-full rounded-lg border border-slate-300 bg-white hover:bg-slate-50 py-1 text-[11px] font-semibold text-slate-700 cursor-pointer"
                            >
                              {tr("Annuler le téléchargement")}
                            </button>
                          </div>
                        )}

                        {!isDownloading && isInstalled && info.integrity && (
                          <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                            <span role="status" data-testid={`integrity-${m.id}`}>
                              {verifying===m.id ? tr("Vérification en cours…") : info.integrity==='verified'
                                ? tr("Fichier vérifié (SHA-256)") : tr("Vérification au premier usage")}
                            </span>
                            <button type="button" disabled={busy} onClick={()=>handleVerify(m.id)}
                              data-testid={`verify-model-${m.id}`}
                              className="min-h-11 font-semibold text-indigo-700 disabled:opacity-50">
                              {tr("Vérifier le fichier")}
                            </button>
                          </div>
                        )}
                        {!isDownloading && (isInstalled || damaged || info.partialBytes > 0) && (
                          <div className="flex items-center justify-between gap-2 pt-1">
                            <span className={`inline-flex items-center gap-1 text-[11px] font-semibold ${damaged?'text-red-700':'text-emerald-700'}`}>
                              {damaged ? tr("Fichier endommagé. Téléchargez-le à nouveau.") : isInstalled ? <><CheckCircle2 size={13} /> {tr("Installé (")}{formatBytes(info.bytes)})</> : tr("{} déjà reçus", formatBytes(info.partialBytes))}
                            </span>
                            <button
                              type="button"
                              data-testid={`delete-model-${m.id}`}
                              disabled={busy}
                              onClick={() => setPendingDeleteModel(isInstalled || damaged
                                ? {...m,sizeLabel:formatBytes(info.bytes+(info.partialBytes || 0))}
                                : {...m,partial:true,sizeLabel:formatBytes(info.partialBytes)})}
                              className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2 py-1 text-[11px] font-medium text-red-600 hover:bg-red-50 cursor-pointer"
                            >
                              <Trash2 size={12} /> {tr("Supprimer")}
                            </button>
                          </div>
                        )}

                        {!isDownloading && !isInstalled && (
                          <div className="pt-1">
                            <button
                              type="button"
                              data-testid={`download-model-${m.id}`}
                              disabled={Boolean(reason || progress || testing || modelStatus.activeModelId)}
                              onClick={() => {
                                if (!modelStatus.available) {
                                  notify?.(tr("Téléchargement disponible uniquement dans l’application Android."), 'error');
                                  return;
                                }
                                requestInstall(m);
                              }}
                              className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-400 disabled:cursor-not-allowed px-3 py-1.5 text-[11px] font-semibold text-white cursor-pointer"
                            >
                              <Download size={12} /> {info.readyToInstall ? tr("Vérifier et installer") : damaged ? tr("Télécharger à nouveau ({})",m.sizeLabel) : info.partialBytes ? tr("Reprendre le téléchargement") : tr("Télécharger (") + m.sizeLabel + ")"}
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-800 block" htmlFor="ai-system-prompt">
                  {tr("Prompt général (ton et comportement de l’IA)")}
                </label>
                <p className="text-[11px] text-slate-500">
                  {tr("Utilisé pour les analyses et les résumés. Les réponses suivent votre consigne.")}
                </p>
                <textarea
                  id="ai-system-prompt"
                  data-testid="ai-system-prompt"
                  rows={4}
                  value={ai.systemPrompt}
                  onChange={(e) => updateAi({ systemPrompt: e.target.value })}
                  placeholder={tr("Ex. Réponds toujours en français, de manière concise et professionnelle…")}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
                />
              </div>
            </div>
          )}

          {tab === 'notif' && (
            <div className="space-y-4">
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 px-3.5 py-1">
                <Switch
                  checked={notif.enabled}
                  onChange={(v) => updateNotif({ enabled: v })}
                  label={tr("Activer les notifications")}
                  hint={tr("Prévient lors de l’arrivée de nouveaux emails.")}
                />
                <div className="flex items-center justify-between gap-3 py-2.5">
                  <div>
                    <div className="text-xs font-semibold text-slate-800">{tr("Filtrer les alertes")}</div>
                    <div className="text-[11px] text-slate-500">{tr("Évite le bruit des newsletters automatiques.")}</div>
                  </div>
                  <NiceSelect
                    value={notif.mode}
                    testId="notif-mode-select"
                    align="right"
                    onChange={(val) => updateNotif({ mode: val })}
                    options={[
                      { value: 'all', label: tr("Tous les messages") },
                      { value: 'unread', label: tr("Non lus importants") },
                      { value: 'trusted', label: tr("Expéditeurs de confiance") },
                    ]}
                  />
                </div>
                <Switch
                  checked={notif.showPreview}
                  onChange={(v) => updateNotif({ showPreview: v })}
                  label={tr("Afficher un aperçu sur l’écran verrouillé")}
                />
                <Switch
                  checked={notif.sound}
                  onChange={(v) => updateNotif({ sound: v })}
                  label={tr("Son et vibration")}
                />
                <Switch
                  checked={notif.idleMode}
                  onChange={(v) => updateNotif({ idleMode: v })}
                  label={tr("Mode instantané IMAP IDLE (Android)")}
                  hint={tr("Maintient la connexion ouverte pour des alertes immédiates (avec petite notification permanente Android).")}
                />
                <Switch
                  checked={notif.quietHoursEnabled}
                  onChange={(v) => updateNotif({ quietHoursEnabled: v })}
                  label={tr("Heures silencieuses")}
                  hint={tr("Silencieux de {} à {}.", notif.quietStart, notif.quietEnd)}
                />
              </div>

              {notif.quietHoursEnabled && (
                <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
                  <label className="space-y-1">
                    <span className="font-semibold text-slate-600">{tr("Début")}</span>
                    <input
                      type="time"
                      value={notif.quietStart}
                      onChange={(e) => updateNotif({ quietStart: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-semibold text-slate-600">{tr("Fin")}</span>
                    <input
                      type="time"
                      value={notif.quietEnd}
                      onChange={(e) => updateNotif({ quietEnd: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                    />
                  </label>
                </div>
              )}

              {mailboxes.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-bold text-slate-800">{tr("Par boîte mail")}</div>
                  <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 px-3.5 py-1">
                    {mailboxes.map((box) => (
                      <Switch
                        key={box.email}
                        checked={notif.perMailbox?.[box.email] !== false}
                        onChange={() => toggleMailboxNotif(box.email)}
                        label={box.label || box.email}
                        hint={box.email}
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === 'privacy' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 flex items-start gap-2.5 text-xs text-emerald-900">
                <Lock size={16} className="text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold">{tr("Stockage local chiffré")}</div>
                  <p className="text-[11px] text-emerald-800/90 mt-0.5">
                    {tr("Les mots de passe IMAP/SMTP sont protégés dans Android Keystore. Les sauvegardes cloud non chiffrées (`allowBackup`) sont désactivées. Les images distantes sont bloquées par défaut.")}
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-bold text-slate-800">
                  {tr("Expéditeurs et domaines autorisés pour les images (")}{trustedSenders.length})
                </div>
                {trustedSenders.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-slate-300 p-4 text-center text-xs text-slate-500">
                    {tr("Aucun expéditeur autorisé. Toutes les images distantes sont actuellement bloquées.")}
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                    {trustedSenders.map((entry) => (
                      <div key={entry} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                        <span className="truncate font-mono text-slate-700">{entry}</span>
                        <button
                          type="button"
                          onClick={() => onRemoveTrustedSender?.(entry)}
                          title={tr("Révoquer")}
                          className="rounded-lg p-1.5 text-red-600 hover:bg-red-50 cursor-pointer"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'about' && (
            <div className="space-y-3 text-xs text-slate-600">
              <div className="rounded-xl border border-slate-200 p-4 space-y-1.5">
                <div className="text-sm font-bold text-slate-900">{brandName} · XDP Advanced Dynamic AI Systems LLC</div>
                <p>{tr("Client email multi-comptes autonome exécuté sur votre téléphone (Capacitor + React 19 + moteur IMAP/SMTP natif Android).")}</p>
                <p className="text-[11px] text-slate-500 pt-1">
                  Sécurité : DOMPurify + iframe sandboxé sans JS + TLS strict + bouclier anti-prompt-injection 5 couches.
                </p>
                <p className="text-[11px] text-slate-500">
                  Proofbird <a className="underline" href="./proofbird-notice.txt">FR</a> · <a className="underline" href="./proofbird-en-notice.txt">EN</a> · Qwen 2.5 · <a className="underline" href="./apache-license.txt">Apache-2.0</a><br/>
                  <a className="underline" href="./proofbird-es-notice.txt">Proofbird ES</a> · <a className="underline" href="./proofbird-es-license.txt">CC BY 4.0</a><br/>
                  {channel!=='fdroid' && <>Liquid AI · <a className="underline" href="./liquid-license.txt">LFM Open License</a> · </>}Hugging Face.
                </p>
                <details><summary>{tr("Licence llama.cpp")}</summary><pre className="whitespace-pre-wrap">{llamaLicense}</pre></details>
              </div>
              <div className="text-xs px-4 py-2"><a className="underline" href="./gpl-3.txt">XDP Mail · GPL-3.0-or-later</a> · <a className="underline" href="https://github.com/xavdp-pro/xdp-mail">Source</a></div>
              {channel==='direct' && <XdpPayment />}
            </div>
          )}
        </div>
      </div>

      <UiDialogModal
        open={Boolean(pendingDownloadModel)}
        details={pendingDownloadModel && (
          <div className="space-y-1 text-xs text-slate-700" data-testid="model-license">
            <b>{tr("Licence :")} {pendingDownloadModel.license}</b>
            {pendingDownloadModel.commercialNotice && (
              <p className="rounded-lg bg-amber-50 p-2 text-amber-950">{pendingDownloadModel.commercialNotice}</p>
            )}
          </div>
        )}
        mode="confirm"
        title={pendingDownloadModel?.localOnly ? tr("Installer {} hors ligne ?",pendingDownloadModel.label) : tr("Télécharger {} ?", pendingDownloadModel?.label || '')}
        message={
          pendingDownloadModel?.localOnly
            ? tr("Le fichier complet est sur ce téléphone. Il sera vérifié avant installation, sans connexion.")
            : pendingDownloadModel
            ? tr("Taille : {} (stocké localement sur votre téléphone, utilisable hors ligne).\n\nRéseau détecté : {}{}\n\nSouhaitez-vous lancer le téléchargement maintenant ?", pendingDownloadModel.sizeLabel, modelStatus.networkType === 'wifi'
                ? tr('Wi-Fi (idéal)')
                : modelStatus.networkType === 'cellular'
                  ? tr('Données mobiles (4G/5G) — autorisez seulement si votre forfait data (ex. Orange, Free…) est adapté.')
                  : modelStatus.networkType === 'metered'
                    ? tr("Réseau limité · Ce téléchargement peut consommer votre forfait.")
                    : modelStatus.networkType === 'ethernet' ? 'Ethernet' : tr('Inconnu'), modelStatus.freeBytes > 0 ? '\n' + tr('Espace libre : {}.', formatBytes(modelStatus.freeBytes)) : '')
            : ''
        }
        confirmLabel={
          pendingDownloadModel?.localOnly ? tr("Vérifier et installer") : modelStatus.networkType === 'cellular'
            ? tr("Télécharger en 4G/5G ({})", pendingDownloadModel?.sizeLabel || '')
            : modelStatus.networkType === 'metered'
              ? tr("Télécharger sur ce réseau limité ({})", pendingDownloadModel?.sizeLabel || '')
              : tr("Télécharger ({})", pendingDownloadModel?.sizeLabel || '')
        }
        cancelLabel={tr("Plus tard")}
        onConfirm={handleConfirmDownload}
        onCancel={() => setPendingDownloadModel(null)}
      />

      <UiDialogModal
        open={Boolean(pendingDeleteModel)}
        mode="confirm"
        danger
        title={pendingDeleteModel?.partial ? tr("Supprimer le fichier partiel ?") : tr("Supprimer ce modèle IA local ?")}
        message={tr("Supprimer {} ({}) de l’appareil ? Vous pourrez le retélécharger à tout moment.", pendingDeleteModel?.label || '', pendingDeleteModel?.sizeLabel || '')}
        confirmLabel={tr("Supprimer")}
        onConfirm={handleConfirmDeleteModel}
        onCancel={() => setPendingDeleteModel(null)}
      />
    </div>
  );
}
