import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {access,constants} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {isAbsolute,join} from 'node:path';
import {languageData,proofread} from '../src/ai/proofbird.js';
import {basicCorrection,correction} from '../src/ai/proofread.js';

const pins={
  fr:'ec9c8c3a7eb0b9350bf5a488f36db46b97f92cc369c97039563c742b46343098',
  en:'fe80ee10aa344b9aa3ffd8a11e1c8b7bc5fefca79df0e03d1599629b7cb47af3',
  es:'9cc8d161ac7ec5629092091fc73010097f911622d1e24c2aa5d40d2e64861a0e'
};

// Keep verified files read-only for the lifetime of the service.
export async function proofWorker({binary,models,timeoutMs=60000}) {
  if(![binary,models].every(isAbsolute))throw Error('Invalid proofreading configuration');
  await access(binary,constants.X_OK);
  const files=new Map();
  for(const [language,digest] of Object.entries(pins)){
    const path=join(models,language+'.onnx');
    const hash=createHash('sha256');
    for await(const chunk of createReadStream(path))hash.update(chunk);
    if(hash.digest('hex')!==digest)throw Error('Proofreader checksum mismatch');
    files.set(language,path);
  }
  let active;
  function close(){active?.kill('SIGKILL');}
  async function generate({action,language,text}){
    if(active)throw Error('busy');
    if(action!=='fix' || !files.has(language) || typeof text!=='string' || !text.trim() ||
        text.length>1200 || text.includes('\0'))throw Error('invalid');
    const proc=spawn(binary,[files.get(language)],{env:{LANG:'C.UTF-8'},stdio:['pipe','pipe','ignore']});
    active=proc;
    const closed=new Promise(resolve=>proc.once('close',resolve));
    const timer=setTimeout(close,timeoutMs);
    const lines=createInterface({input:proc.stdout});
    const reader=lines[Symbol.asyncIterator]();
    const stop=()=>{lines.close();proc.kill('SIGKILL');};
    proc.on('error',stop);
    proc.stdin.on('error',stop);
    proc.stdout.on('error',stop);
    try {
      const model=await languageData(language);
      const source=language==='fr' ? basicCorrection(text).text : text;
      const proposal=await proofread(source,async ({ids,starts})=>{
        proc.stdin.write([...ids,-1,...starts].join(' ')+'\n');
        const {done,value}=await reader.next();
        if(done || !/^\d+( \d+)*$/.test(value))throw Error('unavailable');
        const tags=value.split(' ').map(Number);
        if(tags.length!==starts.length || tags.some(tag=>!Object.hasOwn(model.labels,tag)))throw Error('invalid tags');
        return {tags};
      },language);
      const result=correction(text,proposal,language,model.verbs);
      if(!result)throw Error('invalid changes');
      return result.text;
    }finally{
      clearTimeout(timer);
      stop();
      await closed;
      active=null;
    }
  }
  return {generate,close};
}
