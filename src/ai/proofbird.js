import { correction } from './proofread.js';
import data from './proofbird-data.json' with { type: 'json' };

const {vocab,labels}=data;
function pieces(word) {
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
export function* chunks(text) {
  let ids=[vocab['[CLS]']], starts=[], words=[];
  const finish=()=>({ids:[...ids,vocab['[SEP]']],starts,words});
  for(const match of text.matchAll(/https?:\/\/\S+|[\w.+-]+@[\w.-]+|[\p{L}\p{M}\p{N}_]+|[^\s]/gu)){
    const word=match[0], tokens=pieces(word.replace(/’/g,"'"));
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

function transform(word,label) {
  if(!/^\p{Ll}+$/u.test(word) || !label) return word;
  if(label.startsWith('$TRANSFORM_SUF_')){
    const [from,to]=label.slice(15).split('_');
    if(to!==undefined && word.endsWith(from)) return word.slice(0,word.length-from.length)+to;
  }
  if(label.startsWith('$REPLACE_')) return label.slice(9);
  if(label==='$TRANSFORM_AGREEMENT_PLURAL') return word+'s';
  if(label==='$TRANSFORM_AGREEMENT_SINGULAR' && word.endsWith('s')) return word.slice(0,-1);
  return word;
}

export async function proofread(source,predict) {
  let text=source;
  // Stop repeated predictions before a pair of competing corrections can oscillate.
  const seen=new Set([source]);
  for(let pass=0;pass<3;pass++){
    const edits=[];
    for(const {ids,starts,words} of chunks(text)){
      const {tags}=await predict({ids,starts});
      words.forEach(({word,at},i)=>{
        const to=transform(word,labels[tags[i]]);
        if(to!==word && /^\p{Ll}+$/u.test(to) && correction(word,to)) edits.push({at,word,to});
      });
    }
    let next=text;
    for(const {at,word,to} of edits.reverse()) next=next.slice(0,at)+to+next.slice(at+word.length);
    if(seen.has(next) || !correction(source,next)) break;
    seen.add(next);
    text=next;
  }
  return text;
}
