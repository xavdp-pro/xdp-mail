import {splitDraft} from './draftText.mjs';
import { allowedWord, correction, protectedOffsets } from './proofread.js';
import data from './proofbird-data.json' with { type: 'json' };

export async function languageData(lang){
  if(lang==='en')return (await import('./proofbird-en.json',{with:{type:'json'}})).default;
  if(lang==='es')return (await import('./proofbird-es.json',{with:{type:'json'}})).default;
  if(lang==='fr')return data;
  throw Error('Unsupported proofreading language');
}

function pieces(word,vocab) {
  if(word.length>100) return [vocab['[UNK]']];
  const result=[];
  for(let i=0;i<word.length;){
    let end=word.length;
    const prefix=i?'##':'';
    while(end>i && !Object.hasOwn(vocab,prefix+word.slice(i,end))) end--;
    if(end===i) return [vocab['[UNK]']];
    result.push(vocab[prefix+word.slice(i,end)]);
    i=end;
  }
  return result;
}

// Each label belongs to the first WordPiece of a word. Keep original character offsets for edits.
export function* chunks(text,{vocab}=data) {
  let ids=[vocab['[CLS]']], starts=[], words=[];
  const finish=()=>({ids:[...ids,vocab['[SEP]']],starts,words});
  for(const match of text.matchAll(/https?:\/\/\S+|[\w.+-]+@[\w.-]+|[\p{L}\p{M}\p{N}_]+|[^\s]/gu)){
    const word=match[0], tokens=pieces(word.replace(/’/g,"'"),vocab);
    if(ids.length+tokens.length>255 || (words.length && /[.!?]/.test(words.at(-1).word.at(-1)))) {
      yield finish();
      ids=[vocab['[CLS]']]; starts=[]; words=[];
    }
    starts.push(ids.length);
    ids.push(...tokens);
    words.push({word,at:match.index});
  }
  if(words.length) yield finish();
}

function transform(word,tag,{labels,verbs}) {
  const label=labels[tag];
  if(!/^\p{Ll}+$/u.test(word) || !label) return word;
  if(label.startsWith('$TRANSFORM_VERB_'))return verbs?.[word]?.[tag] || word;
  if(label.startsWith('$TRANSFORM_DIA_')){
    const chars=[...word];
    for(const [,position,letter] of label.slice(15).matchAll(/(\d+)(\p{L})/gu)){
      let n=Number(position);
      const at=chars.findIndex(c=>c.normalize('NFD')[0]===letter.normalize('NFD')[0] && --n===0);
      if(at<0)return word;
      chars[at]=letter;
    }
    return chars.join('');
  }
  if(label.startsWith('$TRANSFORM_SUF_')){
    const [from,to]=label.slice(15).split('_');
    if(to!==undefined && word.endsWith(from)) return word.slice(0,word.length-from.length)+to;
  }
  if(label.startsWith('$REPLACE_')) return label.slice(9);
  if(label==='$TRANSFORM_AGREEMENT_PLURAL') return word+'s';
  if(label==='$TRANSFORM_AGREEMENT_SINGULAR' && word.endsWith('s')) return word.slice(0,-1);
  return word;
}

export async function proofread(source,predict,lang='fr') {
  const {body,tail}=splitDraft(source);
  if(tail) return (body ? await proofread(body,predict,lang) : '')+tail;
  const model=await languageData(lang);
  let text=source;
  // Stop repeated predictions before a pair of competing corrections can oscillate.
  const seen=new Set([source]);
  // One invocation, one language. Keep only the model's tags, never applied
  // edits, so offsets and protection are checked anew for each occurrence.
  const predictions=new Map();
  for(let pass=0;pass<3;pass++){
    const edits=[];
    const mask=protectedOffsets(text);
    for(const {ids,starts,words} of chunks(text,model)){
      // transform() cannot change protected words, numbers or punctuation.
      if (!words.some(({word,at})=>!mask[at] && /^\p{Ll}+$/u.test(word))) continue;
      const key=ids.join(',')+':'+starts.join(',');
      if (!predictions.has(key)) {
        const {tags}=await predict({ids,starts});
        predictions.set(key,tags);
      }
      const tags=predictions.get(key);
      words.forEach(({word,at},i)=>{
        if(mask[at]) return;
        const to=transform(word,tags[i],model);
        if(to!==word && /^\p{Ll}+$/u.test(to) && allowedWord(word,to,lang,model.verbs,model.labels,text,at)) edits.push({at,word,to});
      });
    }
    let next=text;
    for(const {at,word,to} of edits.reverse()) next=next.slice(0,at)+to+next.slice(at+word.length);
    if(seen.has(next) || !correction(source,next,lang,model.verbs,model.labels)) break;
    seen.add(next);
    text=next;
  }
  return text;
}
