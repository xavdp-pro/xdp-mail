import {mailFacts} from "./mailFacts.mjs";
import {splitDraft} from './draftText.mjs';
import {tr, language} from '../locale.js';
import { correction, basicCorrection } from './proofread.js';
import { compatible, usableModel, isProofreader } from './models.js';
/**
 * Run analysis and composition on Android through the LocalAi plugin.
 * Analysis isolates untrusted message content. Replies use only the user instruction.
 * Basic rules cover analysis and French corrections when models are unavailable.
 * Rewriting and reply generation require a compatible installed writing model.
 */
import { registerPlugin, Capacitor } from '@capacitor/core';
import { quotedRequest, reviewedSuggestion } from './writing.js';
import { buildIsolatedPrompt, detectPromptInjection, sanitizeEmailForAi } from './promptShield.js';

const LocalAiPlugin = Capacitor?.isNativePlatform?.() || Capacitor?.isPluginAvailable?.('LocalAi')
  ? registerPlugin('LocalAi')
  : null;

const freeCatalogue=typeof __MAIL_CHANNEL__!=='undefined' && __MAIL_CHANNEL__==='fdroid';

export const AI_MODELS = [
  { id:'proofbird-fr', label:tr("Proofbird · Correction française"), sizeLabel:tr("420 Mo"),
    ramAdvice:tr("Orthographe et grammaire uniquement · 2,6 Go de RAM minimum. Automatique après installation."), license:'Apache-2.0' },
  { id:'proofbird-en', label:tr("Proofbird · Correction anglaise"), sizeLabel:tr("433 Mo"),
    ramAdvice:tr("Correction uniquement · 2,6 Go de RAM minimum. Choisissez la langue dans le brouillon."), license:'Apache-2.0' },
  { id:'proofbird-es', label:tr("Proofbird · Correction espagnole"), sizeLabel:tr("438 Mo"),
    ramAdvice:tr("Correction uniquement · 2,6 Go de RAM minimum. Choisissez la langue dans le brouillon."), license:'CC BY 4.0' },
  ...(freeCatalogue ? [] : [{ id:'lfm2.5-1.2b', label:tr("Liquid AI · LFM2.5 1,2B"), sizeLabel:tr("696 Mo"),
    ramAdvice:tr("Réponses et reformulations · 3,5 Go de RAM minimum."), license:'LFM Open License v1.0',
    commercialNotice:tr("Pour un usage commercial, la licence Liquid AI fixe un seuil de 10 millions USD de chiffre d’affaires annuel. À partir de ce seuil, vérifiez vos droits auprès de Liquid AI ou choisissez un modèle Qwen compatible.") }]),
  {
    id: 'qwen2.5-0.5b',
    label: 'Qwen 2.5 0.5B (Q4_K_M)',
    sizeLabel: tr("491 Mo"),
    ramAdvice: tr("Version légère · 2,6 Go de RAM minimum. Relisez les réponses."),
    license: 'Apache-2.0',
  },
  {
    id: 'qwen2.5-1.5b',
    label: 'Qwen 2.5 1.5B (Q4_K_M)',
    sizeLabel: tr("1,12 Go"),
    ramAdvice: tr("Version complète · 5,2 Go de RAM minimum. Relisez les réponses."),
    license: 'Apache-2.0',
  },
];

export const DEFAULT_AI_SETTINGS = {
  enabled: true,
  modelId: freeCatalogue ? 'qwen2.5-1.5b' : 'lfm2.5-1.2b',
  systemPrompt: tr("Réponds toujours en français, de manière concise, claire et professionnelle. Signale en priorité les urgences, échéances et montants."),
  promptShieldEnabled: true,
  antiPhishingEnabled: true,
  autoBriefingEnabled: true,
  allowCellularDownload: false,
};

export function hasNativeModelDownloader() {
  return Boolean(LocalAiPlugin);
}

export async function getLocalModelStatus() {
  if (!LocalAiPlugin) {
    return { available: false, networkType: 'unknown', freeBytes: -1, models: {} };
  }
  const res = await LocalAiPlugin.getModelStatus();
  return { available: true, ...res };
}

// The last screen refresh may predate a memory drop or another transfer.
async function checkedModel(modelId, confirmedNetwork) {
  const status=await getLocalModelStatus();
  const info=status.models?.[modelId];
  if (!compatible(status,modelId)) throw new Error(tr(info?.blockedReason || "Compatibilité non vérifiée"));
  if (status.activeModelId) throw new Error(tr("Modèle indisponible ou occupé"));
  if (confirmedNetwork && !info.downloaded && status.networkType!==confirmedNetwork)
    throw new Error(tr("Le réseau a changé. Vérifiez la connexion et reprenez le téléchargement."));
  return info;
}

export async function startModelDownload(modelId, { allowCellular = false, localOnly = false, confirmedNetwork } = {}) {
  if (!LocalAiPlugin) throw new Error(tr("Téléchargement disponible uniquement dans l’application Android."));
  const info=await checkedModel(modelId, localOnly ? undefined : confirmedNetwork);
  if (info.downloaded) return;
  if (localOnly) {
    if (!info.readyToInstall) throw new Error(tr("Téléchargement interrompu"));
    return LocalAiPlugin.downloadModel({modelId,localOnly:true,allowCellular:false});
  }
  return LocalAiPlugin.downloadModel({ modelId, allowCellular,
    ...(confirmedNetwork==='metered' ? {allowMetered:true} : {}) });
}

export async function cancelModelDownload(modelId, transferId) {
  if (!LocalAiPlugin) return;
  return LocalAiPlugin.cancelDownload({modelId,transferId});
}

export async function verifyLocalModel(modelId) {
  if (!LocalAiPlugin) throw new Error(tr("Impossible de vérifier le fichier du modèle."));
  const result=await LocalAiPlugin.verifyModel({modelId});
  if (typeof result?.verified!=='boolean') throw new Error(tr("Impossible de vérifier le fichier du modèle."));
  return result.verified;
}

export async function deleteLocalModel(modelId) {
  if (!LocalAiPlugin) return;
  return LocalAiPlugin.deleteModel({ modelId });
}

export function subscribeModelDownloadProgress(handler) {
  if (!LocalAiPlugin || typeof LocalAiPlugin.addListener !== 'function') {
    return Promise.resolve({ remove: () => {} });
  }
  return LocalAiPlugin.addListener('downloadProgress', handler);
}

export const DEFAULT_NOTIF_SETTINGS = {
  enabled: true,
  mode: 'unread', // 'all' | 'unread' | 'trusted'
  showPreview: true,
  sound: true,
  quietHoursEnabled: false,
  quietStart: '22:00',
  quietEnd: '07:30',
  idleMode: true,
  perMailbox: {},
};

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? { ...fallback, ...JSON.parse(raw) } : { ...fallback };
  } catch {
    return { ...fallback };
  }
}

export function loadAiSettings() {
  return readJson('sm:aiSettings', DEFAULT_AI_SETTINGS);
}

export function saveAiSettings(next) {
  const merged = { ...DEFAULT_AI_SETTINGS, ...next };
  localStorage.setItem('sm:aiSettings', JSON.stringify(merged));
  return merged;
}

export function loadNotifSettings() {
  return readJson('sm:notifSettings', DEFAULT_NOTIF_SETTINGS);
}

export function saveNotifSettings(next) {
  const merged = { ...DEFAULT_NOTIF_SETTINGS, ...next };
  localStorage.setItem('sm:notifSettings', JSON.stringify(merged));
  return merged;
}

// Look at the message language independently of the interface language.
const URGENT_RE = /(?<!\p{L})(?:urgent(?:e|ly|es)?|imm[ée]diat(?:e)?|asap|critique|incident|panne|retard|relance|impay[ée]|suspendu|expir[ée]|derni[èe]re\s+relance|mise\s+en\s+demeure|action\s+(?:requise|required)|past\s+due|overdue|acci[oó]n\s+requerida|pago\s+vencido|cuanto\s+antes)(?!\p{L})/iu;
const QUESTION_RE = /[?¿]|(?<!\p{L})(?:pouvez[-\s]vous|peux[-\s]tu|pourriez[-\s]vous|merci\s+de\s+(?:confirmer|valider|envoyer|r[ée]pondre)|qu['’]en\s+penses?|disponible\s+(?:pour|le|demain)|(?:could|can|would)\s+you|please\s+(?:confirm|send|review|reply|respond|approve)|(?:puedes?|podr[ií]as?)\s+(?:confirmar|enviar|revisar|responder|aprobar)|por\s+favor,?\s+(?:confirma|env[ií]a|revisa|responde|aprueba|confirme|env[ií]e|revise|responda|apruebe))(?!\p{L})/iu;
const NOISE_RE = /(se\s+d[ée]sabonner|unsubscribe|newsletter|promotion|promo\b|soldes|offre\s+sp[ée]ciale|ne\s+pas\s+r[ée]pondre|no[-_.]?reply|do\s+not\s+reply|cancelar\s+(?:la\s+)?suscripci[oó]n|darse\s+de\s+baja|bolet[ií]n|oferta\s+especial|no\s+responder)/iu;
const PHISHING_URGENCY_RE = /(v[ée]rifi(?:er|ez)\s+votre\s+compte|compte\s+(?:suspendu|bloqu[ée])|mot\s+de\s+passe\s+expir|paiement\s+refus[ée]|colis\s+bloqu[ée]|verify\s+your\s+account|account\s+suspended|urgent\s+security\s+alert)/i;
const SUSPICIOUS_URL_RE = /https?:\/\/(?:\d{1,3}\.){3}\d{1,3}(?:[:/]|$)|https?:\/\/(?:bit\.ly|tinyurl\.com|t\.co|rb\.gy|is\.gd)\//i;

export function detectPhishing(message = {}, cleanText = '') {
  const alerts = [];
  const fromAddr = String(message.from_address || '').toLowerCase();
  const fromName = String(message.from_name || '').toLowerCase();
  const subject = String(message.subject || '');
  const html = String(message.html || '');
  const domain = fromAddr.includes('@') ? fromAddr.split('@')[1] : '';

  if (fromName && /@/.test(fromName) && !fromName.includes(domain)) {
    alerts.push(tr("Le nom affiché contient une adresse email différente de l’expéditeur réel."));
  }
  if (PHISHING_URGENCY_RE.test(`${subject}\n${cleanText}`)) {
    alerts.push(tr("Langage d’urgence typique d’hameçonnage (compte/paiement/colis bloqué)."));
  }
  if (SUSPICIOUS_URL_RE.test(`${html}\n${cleanText}`)) {
    alerts.push(tr("Contient un lien IP directe ou raccourci (destination masquée)."));
  }
  if (/(?:banque|imp[ôo]ts|ameli|laposte|chronopost|paypal|microsoft|apple|google)/i.test(fromName)
      && domain && !/(?:impots\.gouv\.fr|ameli\.fr|laposte\.fr|chronopost\.fr|paypal\.com|microsoft\.com|apple\.com|google\.com)$/i.test(domain)) {
    alerts.push(tr("Nom de marque officiel affiché depuis un domaine externe ({}).", domain));
  }
  return alerts;
}

function summarizeDeterministic(cleanText, subject) {
  const lines = String(cleanText || '')
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 25 && s.length <= 240 && !/^(--|sent from|envoy[ée] depuis|confidential)/i.test(s));
  const picked = lines.slice(0, 3);
  if (picked.length > 0) return picked;
  return subject ? [String(subject)] : [tr("Aucun texte exploitable dans ce message.")];
}


async function generateComplete(request) {
  try {
    return await LocalAiPlugin.generate(request);
  } catch (error) {
    if (error?.code!=='MAIL_GENERATION_LIMIT') throw error;
    throw new RangeError(tr("Limite du modèle atteinte. Raccourcissez le texte ou la consigne. Brouillon conservé."));
  }
}

async function tryNativeGenerate(prompt, settings, writing=false) {
  if (!LocalAiPlugin || !settings.enabled) return null;
  try {
    const status=await getLocalModelStatus();
    if (status.activeModelId) return null;
    const modelId = usableModel(status, settings.modelId);
    if (!modelId) return null;
    const {system,user,localReply}=typeof prompt==='function' ? prompt(modelId) : prompt;
    if (writing && localReply) return localReply;
    const res = await generateComplete({
      modelId, system, user,
      maxTokens: 256,
    });
    return res?.text ? String(res.text).trim() : null;
  } catch (error) {
    if (writing && error instanceof RangeError) throw error;
    return null;
  }
}

export async function analyzeEmail(message, settings = DEFAULT_AI_SETTINGS) {
  const sanitized = sanitizeEmailForAi({ text: message?.text, html: message?.html });
  const injectionReport = settings.promptShieldEnabled !== false
    ? detectPromptInjection(sanitized.text, sanitized)
    : { suspicious: false, hits: [], hiddenBlocksRemoved: 0, invisibleCharsRemoved: 0 };

  const prompt = buildIsolatedPrompt({
    systemPrompt: settings.systemPrompt,
    task: tr("Analyse cet email et donne : un résumé en 2 à 3 puces courtes, la priorité (urgent/action/info) et l’action recommandée."),
    message,
  });

  const bodyForRules = prompt.cleanText || sanitized.text;
  const fullForRules = `${message?.subject || ''}\n${bodyForRules}`;
  const {dates,amounts}=mailFacts(fullForRules);
  const phishingAlerts = settings.antiPhishingEnabled !== false
    ? detectPhishing(message, bodyForRules)
    : [];

  let priority = 'info';
  if (phishingAlerts.length > 0 || injectionReport.suspicious || URGENT_RE.test(fullForRules)) {
    priority = 'urgent';
  } else if (QUESTION_RE.test(fullForRules)) {
    priority = 'action';
  }

  const llmText = await tryNativeGenerate(prompt, settings);
  const summary = llmText
    ? llmText.split('\n').map((s) => s.replace(/^[-•*]\s*/, '').trim()).filter(Boolean).slice(0, 4)
    : summarizeDeterministic(bodyForRules, message?.subject);

  const suggestedAction = phishingAlerts.length > 0
    ? tr("Ne pas cliquer sur les liens : vérifier l’expéditeur avant toute action.")
    : injectionReport.suspicious
      ? tr("Contenu suspect neutralisé : relire le mail manuellement.")
      : priority === 'urgent'
        ? tr("À traiter en priorité aujourd’hui.")
        : priority === 'action'
          ? tr("Réponse attendue — utiliser « Répondre avec l’IA ».")
          : tr("Informatif — peut être archivé après lecture.");

  return {
    summary,
    priority,
    dates,
    amounts,
    phishingAlerts,
    injectionReport,
    suggestedAction,
    mode: llmText ? 'local-llm' : 'rules-only',
  };
}

// Only cue an opening for single, explicit decisions. Conditional requests,
// questions and compound instructions keep the ordinary reply prompt.
function decisionOpening(modelId,request) {
  if(modelId==='lfm2.5-1.2b'){
    // Keep this cue specific to direct quote decisions in the selected language.
    // Extra clauses, reservations and questions need the general prompt.
    const quote={
      fr:/^(accepter|refuser|décliner) (?:poliment )?le devis(?: de \d+(?:[.,]\d+)? ?(?:EUR|€|USD|GBP))?\.?$/iu,
      en:/^(?:politely |respectfully )?(accept|decline|reject) the quote(?: for \d+(?:[.,]\d+)? ?(?:EUR|€|USD|GBP))?\.?$/iu,
      es:/^(aceptar|rechazar|declinar) (?:educadamente )?el presupuesto(?: de \d+(?:[.,]\d+)? ?(?:EUR|€|USD|GBP))?\.?$/iu,
    }[language]?.exec(request);
    if(!quote)return '';
    return /^(?:accept|aceptar)/iu.test(quote[1])
      ? tr("Transforme la consigne en une phrase en français commençant par « J’accepte ». Recopie l’objet de la décision mot pour mot. N’ajoute rien.")
      : tr("Transforme la consigne en une phrase en français commençant par « Je refuse ». Recopie l’objet de la décision mot pour mot. N’ajoute rien.");
  }
  if (modelId!=='qwen2.5-0.5b' && modelId!=='qwen2.5-1.5b') return '';
  const directive=request.match(/^(?:(?:politely|respectfully) )?(accept|decline|reject|accepter|refuser|décliner|aceptar|rechazar|declinar) /iu);
  if (!directive || /[?!;\n]|\.\s|(?<!\p{L})(?:if|unless|si|sous réserve|à condition|siempre que|provided|and|but|et|mais|y|pero|not|pas|no)(?!\p{L})/iu.test(request)) return '';
  return /^(?:accept|aceptar)/iu.test(directive[1])
    ? tr("Réponds au destinataire en français en une seule phrase au présent. Conserve les détails et les réserves. Commence par « J’accepte ».")
    : tr("Réponds au destinataire en français en une seule phrase au présent. Conserve les détails et les réserves. Commence par « Je refuse ».");
}

// Small writers can turn a tentative time into a firm commitment. Only
// render a complete, unambiguous French request. Keep the reservation verbatim
// and pass the result through the same review as every generated reply.
function pendingAvailability(request) {
  const match=/^Demander à (\p{Lu}[\p{L}\p{M}]*(?:[-’']\p{L}[\p{L}\p{M}]*)*) si ((?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche) à (?:[01]?\d|2[0-3])(?:h|:)[0-5]\d) convient\. (Ma disponibilité (?:reste à confirmer|est à confirmer)\.)$/u.exec(request);
  if (!match) return null;
  const [,name,slot,reservation]=match;
  return 'Bonjour '+name+',\n\nEst-ce que '+slot+' vous convient ?\n'+reservation;
}

export async function draftReply(intent,settings=DEFAULT_AI_SETTINGS) {
  const request=intent.trim();
  if (!request || request.length>600) throw new Error(tr("Précisez votre intention en 600 caractères maximum."));
  // Resolve the actual writer first. Memory pressure can change the selected model.
  const result=await tryNativeGenerate(modelId=>{
    if (modelId==='lfm2.5-1.2b' && language==='fr') {
      const localReply=pendingAvailability(request);
      if (localReply) return {localReply};
    }
    const system=decisionOpening(modelId,request);
    if (system) return {system,user:request+' →'};
    return {
      system:'',
      user:tr("Écris un e-mail court en français. Donne seulement la réponse prête à envoyer.")+' '+request+' '+tr("Sans signature."),
    };
  },settings,true);
  if (!result) throw new Error(tr("Génération indisponible. Vérifiez le modèle de rédaction dans Réglages → Assistant IA."));
  return reviewedSuggestion(request,result,{reply:true});
}

async function runProofbird(text,lang) {
  const {proofread,languageData}=await import('./proofbird.js');
  const model=await languageData(lang);
  const predict=inputs=>LocalAiPlugin.generate({modelId:'proofbird-'+lang,...inputs});
  const result=await proofread(text,predict,lang);
  return correction(text,result,lang,model.verbs,model.labels);
}

export async function rewriteDraft(rawText, action = 'fix', settings = DEFAULT_AI_SETTINGS, proofLanguage=language) {
  const {body,tail}=splitDraft(String(rawText || ''));
  if(tail) {
    if(!body.trim()) return {text:String(rawText),edits:[],mode:'rules-only'};
    const result=await rewriteDraft(body,action,settings,proofLanguage);
    return {...result,text:result.text+tail};
  }
  const clean = body.trim();
  if (!clean) return { text: '', mode: 'rules-only' };
  if (action === 'fix') {
    const source=String(rawText);
    const french=proofLanguage==='fr';
    const basic=french ? basicCorrection(source) : {text:source,edits:[]};
    const fallback=notice=>({...basic,mode:'rules-only',notice});
    const unavailable=()=>fallback(tr("Vérifiez le correcteur {} dans Réglages → Assistant IA.",proofLanguage.toUpperCase()));
    if(!settings.enabled || !LocalAiPlugin)return french ? fallback() : unavailable();
    const id='proofbird-'+proofLanguage;
    try {
      const status=await getLocalModelStatus();
      const info=status.models?.[id];
      if (status.activeModelId) return fallback(tr("Modèle indisponible ou occupé"));
      if(!info?.downloaded)return french ? fallback() : unavailable();
      if(!compatible(status,id))return fallback(tr(info.blockedReason || "Compatibilité non vérifiée"));
      if(source.length>6000)return fallback(tr("Utilisez un brouillon de 6 000 caractères maximum pour Proofbird."));
      const result=await runProofbird(basic.text,proofLanguage);
      const safe=french && result ? correction(source,result.text) : result;
      if(safe)return {...safe,mode:'proofbird',proofLanguage};
      return fallback(tr("La proposition modifiait trop le texte. Brouillon conservé."));
    } catch {
      return unavailable();
    }
  }
  const task = action==='short' ? tr("Raccourcis ce texte") : action==='pro' ? tr("Reformule ce texte dans un ton professionnel") : tr("Propose une autre formulation claire et naturelle");
  if(clean.length>1200) throw new Error(tr("Pour reformuler, utilisez un brouillon de 1 200 caractères maximum."));
  let request=null;
  const proposal = await tryNativeGenerate(modelId=>{
    if (modelId==='lfm2.5-1.2b' && action==='pro') request=quotedRequest(clean,language);
    if (request?.lang==='es') return {
      system:'Reescribe la petición en español formal. Empieza por «Por favor,» y usa el imperativo de usted. Copia las citas con sus comillas, las fechas y los importes sin cambios. Devuelve solo la petición.',
      user:clean+' →',
    };
    const system=tr("Tu rédiges en français. Conserve les faits, dates, noms, montants et engagements. N’ajoute ni lien ni signature. Réponds uniquement par la proposition.");
    return {
      system:request?.lang==='en' ? system+' Copy quotations exactly, including their quotation marks. Keep requests as requests.' : system,
      user:task+' :\n'+clean,
    };
  },settings,true);
  if (!proposal) throw new Error(tr("Reformulation indisponible. Vérifiez le modèle actif dans Réglages → Assistant IA."));
  return {text:reviewedSuggestion(clean,proposal,{request}),mode:'local-llm'};
}

export function buildMorningBriefing(messages = [], settings = DEFAULT_AI_SETTINGS) {
  const unread = (messages || []).filter((m) => !m.read);
  const urgent = [];
  const toReply = [];
  const info = [];
  const noise = [];
  let injectionCount = 0;

  for (const m of unread) {
    const hay = `${m.subject || ''}\n${m.snippet || ''}`;
    const inj = settings.promptShieldEnabled !== false ? detectPromptInjection(hay) : { suspicious: false };
    if (inj.suspicious) injectionCount += 1;
    const isNoise = NOISE_RE.test(`${hay}\n${m.from_address || ''}`);
    if (inj.suspicious || URGENT_RE.test(hay)) urgent.push(m);
    else if (isNoise) noise.push(m);
    else if (QUESTION_RE.test(hay)) toReply.push(m);
    else info.push(m);
  }

  return {
    total: unread.length,
    urgent,
    toReply,
    info,
    noise,
    injectionCount,
    mode: 'rules-only',
  };
}

export async function testModel(modelId) {
  if (!LocalAiPlugin) throw new Error(tr("Moteur Android indisponible"));
  if (!(await checkedModel(modelId)).downloaded) throw new Error(tr("Modèle non installé"));
  const start = performance.now();
  if (isProofreader(modelId)) {
    const lang=modelId.slice(-2);
    const samples={fr:'Les enfants joue dans le jardin.',en:'She work in London.',es:'Los niños juega en el jardín.'};
    const {text}=await runProofbird(samples[lang],lang);
    return 'Proofbird · '+text+' ('+((performance.now()-start)/1000).toFixed(1)+' s)';
  }
  const result = await generateComplete({
    modelId, system: tr("Réponds en français."),
    user: tr("Corrige uniquement les fautes : Bonjour, je vous envoi les document demander. Merci."),
    maxTokens: 48,
  });
  const text = result?.text?.trim();
  if (!text) throw new Error(tr("Réponse vide"));
  return tr("Réponse locale en {} s · {}", ((performance.now()-start)/1000).toFixed(1), text);
}
