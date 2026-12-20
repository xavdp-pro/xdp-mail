import {tr} from '../locale.js';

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
  return text;
}
