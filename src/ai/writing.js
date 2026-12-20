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

// Material details are deliberately compared in order. Human review is still required.
export function reviewedSuggestion(source, generated, {reply=false}={}) {
  let text=generated.trim();
  if (reply && signature.test(text)) {
    text=text.replace(signature,'').trimEnd().replace(closing,'').trimEnd();
  }
  if (!text || text.includes('\u0000')) throw new Error(tr("Proposition vide. Réessayez."));
  if (JSON.stringify(facts(source))!==JSON.stringify(facts(text))) {
    throw new Error(tr("La proposition modifie des chiffres, des liens ou des coordonnées. Texte conservé."));
  }
  if (losesReservation(source,text)) {
    throw new Error(tr("La proposition ne respecte pas votre réserve. Texte conservé."));
  }
  return text;
}
