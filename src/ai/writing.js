import {verbatimParts} from './draftText.mjs';
import {changesUnits} from './units.mjs';
import {missesReplyRequest,addsPromise,changesActions,changesDecision} from './actions.mjs';
import {tr} from '../locale.js';

// Reject explicit commitments even if a later sentence still hedges the claim.
const tentative = /(?<!\p{L})(?:à confirmer|dois encore confirmer|sous réserve|pas encore confirmé[e]?|(?:need|have) to confirm|pending confirmation|to be confirmed|not yet confirmed|subject to confirmation|por confirmar|pendiente de confirmación|sin confirmar|tengo que confirmar|debo confirmar)(?!\p{L})/u;
const commitment = /(?<!\p{L})(?:je (?:suis|serai) (?:bien )?disponible|je confirme|je serai présent[e]?|i(?: am|'m| will be|'ll be) (?:available|free)|i (?:can make it|confirm)|(?:estoy|estaré) disponible|confirmo|puedo asistir)(?!\p{L})/u;
const normalize = value=>value.normalize('NFC').toLowerCase().replaceAll('’',"'").replace(/\s+/gu,' ');

function losesReservation(source,output) {
  const before=normalize(source);
  const after=normalize(output);
  return tentative.test(before) && (!tentative.test(after) || commitment.test(after));
}

// Remove only a trailing signature placeholder, never a placeholder in the body.
const signature = /(?:^|\n)[ \t]*\[(?:votre (?:nom|signature)|your (?:name|signature)|(?:tu|su) (?:nombre|firma))\][ \t]*$/iu;
const closing = /(?:^|\n)[ \t]*(?:best(?: regards)?|kind regards|regards|sincerely|cordialement|bien à vous|saludos(?: cordiales)?|atentamente)[,!.]?[ \t]*$/iu;
const details = /https?:\/\/[^\s<>"']+|www\.[^\s<>"']+|[\w.+-]+@[\w.-]+\.[a-z]+|[+−-]?\d+(?:[.,:h/]\d+)*|[€£$%]|\b(?:USD|EUR|GBP)\b/giu;
function facts(text) {
  return (text.match(details) || []).map(x=>x.replace(/[.,!?;)]+$/,''));
}

// Treat changes in polarity and deadlines as unsafe even when all numbers match.
const protectedTerms = new Set((
  'pas jamais sans aucun aucune ni avant après demain hier aujourd’hui lundi mardi mercredi jeudi vendredi samedi dimanche '+
  'not no never without neither nor before after tomorrow yesterday today monday tuesday wednesday thursday friday saturday sunday '+
  'nunca jamás sin ningún ninguna antes después mañana ayer hoy lunes martes miércoles jueves viernes sábado domingo'
).replaceAll('’',"'").split(' '));

function questionCount(text) {
  return text.replace(details,' ').match(/\?+/g)?.length || 0;
}

function conditions(text) {
  const clean=normalize(text).replace(details,' ').replace(/\b(?:cannot|[a-z]+n't)\b/g,'not');
  return (clean.match(/[\p{L}\p{M}]+(?:'[\p{L}\p{M}]+)*/gu) || [])
    .filter(word=>protectedTerms.has(word));
}

// Mark changed words in both versions, keeping the original punctuation and spacing.
// Inputs are bounded by the 1200-character draft and the native generation limit.
export function compareWording(before,after) {
  const split=text=>text.match(/[\p{L}\p{M}\d]+|\s+|[^\s]/gu) || [];
  const left=split(before),right=split(after);
  const a=left.map(normalize),b=right.map(normalize);
  const lengths=Array.from({length:a.length+1},()=>new Uint16Array(b.length+1));
  for(let i=a.length-1;i>=0;i--)for(let j=b.length-1;j>=0;j--){
    lengths[i][j]=a[i]===b[j] ? 1+lengths[i+1][j+1] : Math.max(lengths[i+1][j],lengths[i][j+1]);
  }
  const old=[],next=[];
  let i=0,j=0;
  while(i<a.length || j<b.length){
    if(i<a.length && j<b.length && a[i]===b[j]){
      old.push({text:left[i++],changed:false});
      next.push({text:right[j++],changed:false});
    }else if(j===b.length || (i<a.length && lengths[i+1][j]>=lengths[i][j+1])){
      old.push({text:left[i],changed:!!a[i].trim()});
      i++;
    }else{
      next.push({text:right[j],changed:!!b[j].trim()});
      j++;
    }
  }
  return {old,next};
}

// Limit the imperative cue to simple, quoted requests. Other drafts keep the
// regular prompt, including questions, conditional requests and reported speech.
const formalVerbs = new Map([
  ['conserva','conserve'], ['envía','envíe'], ['confirma','confirme'], ['mantén','mantenga']
]);
const simpleQuote = /^(?:«[^«»“”"\r\n]+»|“[^«»“”"\r\n]+”|"[^«»“”"\r\n]+")$/u;
function singleQuote(text) {
  const parts=verbatimParts(text);
  return parts.length===1 && simpleQuote.test(parts[0]) ? parts[0] : '';
}

export function quotedRequest(text,lang) {
  if (!singleQuote(text) || /[?!¿¡;\r\n]|\.\s/u.test(text)) return null;
  if (lang==='en' && /^please\s+(?:keep|retain|preserve)\s/iu.test(text) &&
      !/\b(?:if|unless|but|and|or|when)\b/iu.test(text)) return {lang};
  if (lang!=='es' || /(?<!\p{L})(?:si|pero|y|o|cuando|salvo|aunque)(?!\p{L})/iu.test(text)) return null;
  const verb=formalVerbs.get(text.split(/\s/u,1)[0].toLowerCase());
  return verb ? {lang,verb} : null;
}

function checkQuotedRequest(source,text,request) {
  const original=singleQuote(source), candidate=singleQuote(text);
  // Restore delimiters only. Do not repair guessed, omitted or reordered words.
  if (original && candidate && original.slice(1,-1)===candidate.slice(1,-1))
    text=text.replace(candidate,()=>original);
  const opening=normalize(text).replace(/^por favor,? /u,'');
  const preserved=request.lang==='es'
    ? opening.startsWith(request.verb+' ')
    : /^please\s+(?:keep|retain|preserve)\s/iu.test(text);
  if (!preserved)
    throw new Error(tr("La reformulation risque de modifier une action. Texte conservé."));
  return text;
}

// Material details are deliberately compared in order. Human review is still required.
export function reviewedSuggestion(source, generated, {reply=false,request=null}={}) {
  let text=generated.trim();
  if (reply && signature.test(text)) {
    text=text.replace(signature,'').trimEnd().replace(closing,'').trimEnd();
  }
  if (!text || text.includes('\u0000')) throw new Error(tr("Proposition vide. Réessayez."));
  if (!reply && request) text=checkQuotedRequest(source,text,request);
  if (JSON.stringify(verbatimParts(source))!==JSON.stringify(verbatimParts(text))) {
    throw new Error(tr("La proposition modifie une citation ou un extrait de code. Texte conservé."));
  }
  if (JSON.stringify(facts(source))!==JSON.stringify(facts(text))) {
    throw new Error(tr("La proposition modifie des chiffres, des liens ou des coordonnées. Texte conservé."));
  }
  if (losesReservation(source,text)) {
    throw new Error(tr("La proposition ne respecte pas votre réserve. Texte conservé."));
  }
  if (changesUnits(source,text)) {
    throw new Error(tr("La proposition change une date, une durée, une heure ou une unité. Texte conservé."));
  }
  if (JSON.stringify(conditions(source))!==JSON.stringify(conditions(text))) {
    throw new Error(tr("La proposition change une négation ou une échéance. Texte conservé."));
  }
  if (!reply && questionCount(source)>questionCount(text)) {
    throw new Error(tr("La proposition supprime une question. Texte conservé."));
  }
  if (addsPromise(normalize(source).replace(details,' '),normalize(text).replace(details,' '))) {
    throw new Error(tr("La proposition ajoute un engagement. Texte conservé."));
  }
  if (reply && missesReplyRequest(normalize(source),normalize(text))) {
    throw new Error(tr("La proposition ne suit pas votre consigne. Texte conservé."));
  }
  if (changesDecision(normalize(source).replace(details,' '),normalize(text).replace(details,' '))) {
    throw new Error(tr("La proposition change une décision ou le statut d’un paiement. Texte conservé."));
  }
  if (!reply && changesActions(normalize(source).replace(details,' '),normalize(text).replace(details,' '))) {
    throw new Error(tr("La reformulation risque de modifier une action. Texte conservé."));
  }
  return text;
}
