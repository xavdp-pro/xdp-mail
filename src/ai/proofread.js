import {splitDraft} from './draftText.mjs';
// Keep the author's punctuation, whitespace and original order. Only replace aligned words.
const token = /https?:\/\/[^\s]+|[\w.+-]+@[\w.-]+|[\p{L}\p{M}\d_]+/gu;
// Protect the entire identifier, even when the tokenizer splits it into several words.
export function protectedOffsets(text) {
  const mask=new Uint8Array(text.length);
  text=splitDraft(text).body;
  mask.fill(1,text.length);
  // Preserve verbatim excerpts, pasted email replies and Markdown code. Scan
  // delimiters independently so a quote inside a code block cannot expose it.
  for(const pattern of [
    /^[ \t]*>[^\r\n]*/gmu,
    /```[\s\S]*?(?:```|$)/gu,
    /`[^`\r\n]*`/gu,
    /«[^«»]*»/gu,
    /“[^“”]*”/gu,
    /"[^"\r\n]*"/gu,
    /‘[^‘\r\n]*?’(?=[^\p{L}\p{M}]|$)/gu,
  ]) {
    for(const {0:value,index} of text.matchAll(pattern)) mask.fill(1,index,index+value.length);
  }
  // Pair straight quotes on the same line, leaving apostrophes inside words alone.
  let start=-1;
  for(const {0:mark,index} of text.matchAll(/['\r\n]/gu)) {
    if(mark!=="'") {start=-1;continue;}
    if(start<0) {
      if(!/[\p{L}\p{M}\p{N}]/u.test(text[index-1] || '')) start=index;
    } else if(!/[\p{L}\p{M}\p{N}]/u.test(text[index+1] || '')) {
      mask.fill(1,start,index+1);
      start=-1;
    }
  }
  for(const {0:value,index} of text.matchAll(/\S+/gu)) {
    if(/@|:\/\/|[\p{L}\p{M}\p{N}][.\/_\\-][\p{L}\p{N}]/u.test(value))
      mask.fill(1,index,index+value.length);
  }
  return mask;
}
const fold = s => s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
const locked = /^(?:non|oui|jamais|sans|pas|plus|moins|aucun|aucune|demain|hier|aujourd|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre)$/iu;
const pairs = ['a à','ou où','et est','son sont','on ont','ces ses','ce se','sa ça','cette cet','leur leurs','peut peux','ai ais','es est','été était','fait fais','envoi envoie','vois voit','suis suit','va vas','au aux','du des','quel quelle quels quelles'];
const protectedWords = {
  en: /^(?:no|not|never|none|without|yes|tomorrow|today|yesterday|monday|tuesday|wednesday|thursday|friday|saturday|sunday|january|february|march|april|may|june|july|august|september|october|november|december)$/i,
  es: /^(?:no|sí|nunca|jamás|sin|menos|más|mañana|hoy|ayer|lunes|martes|miércoles|jueves|viernes|sábado|domingo|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)$/iu,
};

// Some plausible one-letter edits change the strength or owner of a promise.
const fixedTerms={
  fr:/^(?:mille|cent|cents|mois|euro|euros|heure|heures|dois|doit|devrais|devrait|pourrais|pourrait)$/iu,
  en:/^(?:cannot|can|could|will|would|must|might|should|shall|hundred|thousand|million|billion)$/iu,
  es:/^(?:puedo|podemos|debo|debemos|pago|pagos|cien|mil|millón|millones)$/iu,
};
const spanishSubjects={
  P1S:/\byo$/iu, P1P:/\bnosotr[oa]s$/iu,
  P2S:/(?:^|\s)tú$/iu, P2P:/\bvosotr[oa]s$/iu,
  P3S:/(?:^|\s)(?:él|ella|usted|(?:el|la|un|una) +\p{L}+)$/iu,
  P3P:/(?:^|\s)(?:ellos|ellas|ustedes|(?:los|las|unos|unas) +\p{L}+)$/iu,
};
function spanishAgreement(text,at,tag){
  const target=/^\$TRANSFORM_VERB_P[123][SP]_(P[123][SP])$/.exec(tag)?.[1];
  if(!target)return false;
  // A verb alone can be a complete Spanish sentence. Preserve its implicit subject.
  const context=text.slice(Math.max(0,at-96),at);
  if(!/[ \t]$/.test(context))return false;
  return spanishSubjects[target].test(context.replace(/(?:[ \t]+no)?[ \t]+$/iu,''));
}

export function allowedWord(a,b,language,verbs,labels,text,at) {
  if (a===b) return true;
  if (/[\d@_:/]/.test(a+b) || locked.test(a) || locked.test(b)) return false;
  if(fixedTerms[language]?.test(a) || fixedTerms[language]?.test(b))return false;
  if(language==='fr'){
    if(/rais?$/iu.test(a) && /rais?$/iu.test(b))return false;
    if(/^(?:confirm|sign|accept|refus|valid|annul|autoris|approuv|pay|livr)(?:e|é)$/iu.test(a) && fold(a)===fold(b))return false;
  }
  if (language!=='fr') {
    // Limit foreign-language suggestions to inflections and accent changes.
    const reserved=protectedWords[language];
    if(!reserved || reserved.test(a) || reserved.test(b) || !/^\p{Ll}+$/u.test(a) || !/^\p{Ll}+$/u.test(b)) return false;
    // Spanish final stress can change the speaker and tense (pago vs pagó).
    // Check both directions before accepting a verb mapping or an accent edit.
    if(language==='es' && fold(a)===fold(b)){
      const known=w=>verbs && Object.hasOwn(verbs,w);
      if(known(a) && known(b)) return false;
      if((!verbs || known(a) || known(b)) && (/[éíó]$/u.test(a) || /[éíó]$/u.test(b))) return false;
    }
    if(verbs && Object.hasOwn(verbs,a)){
      const matches=Object.keys(verbs[a]).filter(tag=>verbs[a][tag]===b);
      if(matches.length)return language==='en' || matches.some(tag=>spanishAgreement(text,at,labels?.[tag]));
      if(language==='es' && fold(a)!==fold(b))return false;
    }
    if(language==='es' && verbs && Object.hasOwn(verbs,b) && fold(a)!==fold(b))return false;
    if(language==='en'){
      if(['am is are','have has','do does'].some(group=>group.split(' ').includes(a) && group.split(' ').includes(b))) return true;
      return a.length>=3 && (a+'s'===b || b+'s'===a);
    }
    const stem=word=>word.replace(/(?:as?|os?|es|s)$/u,'');
    return fold(a)===fold(b) || (stem(a).length>=3 && stem(a)===stem(b));
  }
  if (/\p{Lu}/u.test(a.slice(1)) || /^\p{Lu}/u.test(a)) return false;
  if (fold(a)===fold(b)) return true;
  if (pairs.some(p=>p.split(' ').includes(a) && p.split(' ').includes(b))) return true;
  const x=fold(a), y=fold(b);
  if (x.length<4 || y.length<4 || Math.abs(x.length-y.length)>3) return false;
  const stem = w => w.replace(/(?:er|ez|es|ent|ais|ait|aient|ee?s?|ons|s|t|x)$/,'');
  if(stem(x).length>=3 && stem(x)===stem(y)) return true;
  let i=0;
  while(i<x.length && x[i]===y[i]) i++;
  // One typo, missing letter, extra letter or transposition.
  return (i>=2 || x.length>=6) && (x.slice(i+1)===y.slice(i) || x.slice(i)===y.slice(i+1)
    || x.slice(i+1)===y.slice(i+1) || (x[i]===y[i+1] && x[i+1]===y[i] && x.slice(i+2)===y.slice(i+2)));
}

function applyTextEdits(original,edits) {
  let text=original;
  for(const {at,from,to} of [...edits].reverse()) text=text.slice(0,at)+to+text.slice(at+from.length);
  return {text,edits};
}

export function correction(original, candidate, language='fr', verbs=null, labels=null) {
  if(splitDraft(original).tail!==splitDraft(candidate).tail) return null;
  const before = [...original.matchAll(token)];
  const after = [...candidate.matchAll(token)];
  if (before.length!==after.length) return null;
  const mask=protectedOffsets(original);
  const edits=[];
  for(let i=0;i<before.length;i++){
    const from=before[i][0], to=after[i][0];
    if(from!==to && mask[before[i].index]) return null;
    if(!allowedWord(from,to,language,verbs,labels,original,before[i].index)) return null;
    if(from!==to) edits.push({at:before[i].index,from,to});
  }
  return applyTextEdits(original,edits);
}

export function basicCorrection(original) {
  const {body,tail}=splitDraft(original);
  if(tail) {
    const result=basicCorrection(body);
    return {...result,text:result.text+tail};
  }
  const mask=protectedOffsets(original);
  // Keep UTF-16 offsets aligned with the editor while hiding identifiers from the rules.
  const candidate=original.replace(/\S+/gu,(word,index)=>mask[index]?' '.repeat(word.length):word);
  const corrected=candidate
    .replace(/(?<![\p{L}\p{M}\p{N}_])(je (?:vous |te |lui |leur )?)envoi(?![\p{L}\p{M}\p{N}_])/giu,'$1envoie')
    .replace(/(?<![\p{L}\p{M}\p{N}_])(les|des|mes|ces|vos|nos) (document|fichier|message|rapport|dossier|contrat|facture|pièce|information)(?![\p{L}\p{M}\p{N}_])/giu,
      (all,det,noun)=>noun.endsWith('s')?all:det+' '+noun+'s')
    .replace(/(?<![\p{L}\p{M}\p{N}_])(documents|fichiers|dossiers|contrats|rapports) demander(?![\p{L}\p{M}\p{N}_])/giu,'$1 demandés')
    .replace(/(?<![\p{L}\p{M}\p{N}_])(factures|pièces|informations) demander(?![\p{L}\p{M}\p{N}_])/giu,'$1 demandées')
    .replace(/(?<![\p{L}\p{M}\p{N}_])(vous) avez envoyer(?![\p{L}\p{M}\p{N}_])/giu,'$1 avez envoyé')
    .replace(/(?<![\p{L}\p{M}\p{N}_])(ils|elles) sont arriver(?![\p{L}\p{M}\p{N}_])/giu,(_,p)=>p+' sont arrivé'+(p.toLowerCase()==='elles'?'es':'s'));
  const edits=correction(candidate,corrected)?.edits || [];
  return applyTextEdits(original,edits);
}

export function draftBody(root) {
  let text='';
  const spans=[];
  function walk(node) {
    if (node.nodeType===3) {
      spans.push({node,start:text.length,end:text.length+node.length});
      text+=node.data;
      return;
    }
    if(node.nodeType!==1 || node.matches('blockquote,[data-gbs-sig],script,style')) return;
    if(node.tagName==='BR') {text+='\n';return;}
    const block=node!==root && node.matches('p,div,li,ul,ol,h1,h2,h3');
    if(block && text && !text.endsWith('\n')) text+='\n';
    for(const child of node.childNodes) walk(child);
    if(block && !text.endsWith('\n')) text+='\n';
  }
  walk(root);
  return {text:text.trimEnd(),spans};
}

export function applyEdits(spans, edits) {
  const steps=edits.map(edit=>({...edit,span:spans.find(s=>s.start<=edit.at && s.end>=edit.at+edit.from.length)}));
  if(steps.some(({span,at,from})=>!span || span.node.data.slice(at-span.start,at-span.start+from.length)!==from)) return false;
  for (const {span,at,from,to} of steps.reverse()) span.node.replaceData(at-span.start,from.length,to);
  return true;
}
