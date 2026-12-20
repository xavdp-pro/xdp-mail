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
