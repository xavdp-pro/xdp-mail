// Recognize conventional plain-text mail boundaries independently of the UI language.
// A single From or Subject line is not enough to classify a pasted message.
const separator = /^(?:--[ \t]*|-{2,}[ \t]*(?:original message|forwarded message|message (?:d['’]origine|original|transféré)|mensaje (?:original|reenviado))[ \t]*-{2,}|(?:begin forwarded message|début du message transféré|inicio del mensaje reenviado)[ \t]*:)$/iu;
const attribution = /^(?:on\s+.+\s+wrote|le\s+.+\s+a écrit|el\s+.+\s+escribió)\s*:$/iu;
const sender = /^(?:from|de)\s*:\s*\S/iu;
const sent = /^(?:sent|date|envoyé(?:e)?(?: le)?|enviado(?: el)?|fecha)\s*:\s*\S/iu;

export function splitDraft(text) {
  const lines=text.split(/\r\n|[\r\n]/u);
  let offset=0;
  for(let i=0;i<lines.length;i++){
    const line=lines[i].trim();
    const next=lines[i+1]?.trim() || '';
    if(separator.test(line) || attribution.test(line) ||
        (sender.test(line) && sent.test(next)) ||
        (/^(?:on|le|el)\s/iu.test(line) && next.includes('@') && attribution.test(line+' '+next))){
      const body=text.slice(0,offset).trimEnd();
      return {body,tail:text.slice(body.length)};
    }
    offset+=lines[i].length;
    offset+=text.startsWith('\r\n',offset)?2:1;
  }
  return {body:text,tail:''};
}

export function verbatimMask(text) {
  const mask=new Uint8Array(text.length);
  // Preserve verbatim excerpts, pasted email replies and Markdown code. Scan
  // delimiters independently so a quote inside a code block cannot expose it.
  for(const pattern of [
    /^[ \t]*>[^\r\n]*/gmu,
    /```[\s\S]*?(?:```|$)/gu,
    /`[^`\r\n]*`/gu,
    /"[^"]*"/gu,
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
  // Pair nested French and curly double quotes without losing the outer text.
  for(const [open,close] of [['«','»'],['“','”']]) {
    const stack=[];
    for(let i=0;i<text.length;i++) {
      if(text[i]===open) stack.push(i);
      if(text[i]===close && stack.length) mask.fill(1,stack.pop(),i+1);
    }
  }
  return mask;
}

// Preserve the order, case, punctuation, and exact contents of quoted material.
export function verbatimParts(text) {
  const mask=verbatimMask(text);
  const parts=[];
  for(let i=0;i<mask.length;) {
    if(!mask[i]) { i++; continue; }
    const start=i;
    while(mask[i]) i++;
    parts.push(text.slice(start,i));
  }
  return parts;
}
