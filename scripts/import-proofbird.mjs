// Extract data from a local checkout of each pinned model. No model weights are bundled.
import { readFileSync,writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root=process.argv[2];
if(!root) throw Error('Expected a directory containing en/ and es/ model files');
for(const lang of ['en','es']){
  const read=file=>readFileSync(join(root,lang,file),'utf8');
  const vocab=JSON.parse(read('tokenizer.json')).model.vocab;
  const labels=Object.values(JSON.parse(read('config.json')).id2label);
  const verbs=Object.create(null);
  for(const line of read('verb-form-vocab.txt').trim().split(/\r?\n/)){
    const [words,tags]=line.split(':');
    // Keep present-tense agreement. Tense changes can alter a commitment.
    if(lang==='en' && !['VB_VBZ','VBZ_VB'].includes(tags))continue;
    const tag=labels.indexOf('$TRANSFORM_VERB_'+tags);
    if(tag<0) continue;
    const [from,to]=words.split('_');
    if(!/^\p{Ll}+$/u.test(from) || !/^\p{Ll}+$/u.test(to))continue;
    const forms=verbs[from]??={};
    if(Object.hasOwn(forms,tag) && forms[tag]!==to) forms[tag]=null;
    else forms[tag]=to;
  }
  writeFileSync('src/ai/proofbird-'+lang+'.json',JSON.stringify({vocab,labels,verbs})+'\n');
  writeFileSync('public/proofbird-'+lang+'-notice.txt',read('NOTICE').trimEnd()+'\n\nXDP Mail extracts the token vocabulary, ordered labels and a subset of verb forms for local agreement checks. Model weights are downloaded separately.\n');
  if(lang==='es')writeFileSync('public/proofbird-es-license.txt',read('LICENSE').trimEnd()+'\n');
}
