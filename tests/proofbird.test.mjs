import test from 'node:test';
import assert from 'node:assert/strict';
import {chunks,proofread} from '../src/ai/proofbird.js';
import {usableModel} from '../src/ai/models.js';
import data from '../src/ai/proofbird-data.json' with {type:'json'};

test('proofreading is never a writing model',()=>{
  const models={'proofbird-fr':{downloaded:true,blockedReason:''}};
  assert.equal(usableModel({models},'proofbird-fr'),null);
});
test('conservative agreements preserve punctuation, URLs and line breaks',async()=>{
  const source='Les enfants joue dans le jardin.\nhttps://exemple.fr/joue 14h30';
  const tag=data.labels.indexOf('$TRANSFORM_SUF__nt');
  const out=await proofread(source,async({ids,starts})=>({tags:starts.map(i=>ids[i]===data.vocab.joue?tag:0)}));
  assert.equal(out,source.replace(' joue ',' jouent '));
});
test('bounded input including unknown words',()=>{
 for(const {ids,starts} of chunks('très '.repeat(603)+'🪻')){
  assert.ok(ids.length<=256 && starts.length);
  assert.equal(ids[0],11);assert.equal(ids.at(-1),12);
 }
});

test('language-specific tokenizers and tags stay paired across switches',async()=>{
  const {languageData}=await import('../src/ai/proofbird.js');
  const cases=[
    ['en',101,102,'She work in London.','work','$TRANSFORM_VERB_VB_VBZ','She works in London.'],
    ['es',4,5,'La reunion es el jueves.','reunion','$TRANSFORM_DIA_1ó','La reunión es el jueves.'],
    ['es',4,5,'Los niños juega en el jardín.','juega','$TRANSFORM_VERB_P3S_P3P','Los niños juegan en el jardín.'],
    ['es',4,5,'Yo tiene una pregunta.','tiene','$TRANSFORM_VERB_P3S_P1S','Yo tengo una pregunta.'],
    ['en',101,102,'They is ready.','is','$REPLACE_are','They are ready.'],
    ['fr',11,12,'Les enfants joue.','joue','$TRANSFORM_SUF__nt','Les enfants jouent.'],
  ];
  for(const [lang,start,end,input,word,label,expected] of cases){
    const data=await languageData(lang);
    const tag=data.labels.indexOf(label);
    assert.ok(tag>0,label);
    let pass=0;
    const out=await proofread(input,async({ids,starts})=>{
      assert.equal(ids[0],start);
      assert.equal(ids.at(-1),end);
      const positions=[...chunks(input,data)][0].words;
      const tags=starts.map((_,i)=>!pass && positions[i].word===word?tag:0);
      pass++;
      return {tags};
    },lang);
    assert.equal(out,expected);
  }
  await assert.rejects(languageData('it'), /Unsupported/);
});

test('all proofreading models are excluded from reply generation',()=>{
  for(const lang of ['fr','en','es']){
    const id='proofbird-'+lang;
    const models={[id]:{downloaded:true,blockedReason:''},writer:{downloaded:true,blockedReason:''}};
    assert.equal(usableModel({models,recommendedModelId:id},id),'writer');
  }
});

test('a prediction inside an identifier does not suppress valid edits elsewhere',async()=>{
  const text='REF-joue-123 joue.png Les enfants joue.';
  const tag=data.labels.indexOf('$TRANSFORM_SUF__nt');
  const output=await proofread(text,async({ids,starts})=>({tags:starts.map(i=>ids[i]===data.vocab.joue?tag:0)}));
  assert.equal(output,'REF-joue-123 joue.png Les enfants jouent.');
});

test('the same predicted change is skipped in quotations and kept outside them',async()=>{
  for(const [lang,prefix,word,tag,to] of [
    ['en','she','work','$TRANSFORM_VERB_VB_VBZ','works'],
    ['es','la','reunion','$TRANSFORM_DIA_1ó','reunión'],
    ['fr','les enfants','joue','$TRANSFORM_SUF__nt','jouent'],
  ]){
    const model=await (await import('../src/ai/proofbird.js')).languageData(lang);
    const label=model.labels.indexOf(tag);
    assert.ok(label>0);
    const phrase=prefix+' '+word;
    const frozen='📎 «'+phrase+'» “'+phrase+'” `'+phrase+'`\n> '+phrase+'\n';
    const source=frozen+phrase;
    let pass=0;
    const output=await proofread(source,async({starts})=>{
      const words=[...chunks(source,model)][0].words;
      const tags=starts.map((_,i)=>!pass && words[i].word===word?label:0);
      pass++;
      return {tags};
    },lang);
    assert.equal(output,frozen+prefix+' '+to);
  }
});

test('Spanish accent changes cannot silently change the payer or tense',async()=>{
  const {languageData}=await import('../src/ai/proofbird.js');
  const {correction}=await import('../src/ai/proofread.js');
  const model=await languageData('es');
  for(const [a,b] of [['pago','pagó'],['pagué','pague'],['acepto','aceptó'],['confirmo','confirmó'],
    ['autorizo','autorizó'],['envío','envió'],['rechazo','rechazó'],['deposito','depositó']]){
    for(const verbs of [model.verbs,null]){
      assert.equal(correction(a,b,'es',verbs),null,a);
      assert.equal(correction(b,a,'es',verbs),null,b);
    }
  }
  assert.equal(correction('cafe','café','es',model.verbs).text,'café');
  const source='No pago la reunion';
  const words=[...chunks(source,model)][0].words;
  const accent=model.labels.indexOf('$TRANSFORM_DIA_1ó');
  assert.ok(accent>0);
  let first=true;
  const actual=await proofread(source,async({starts})=>{
    const tags=starts.map((_,i)=>first && ['pago','reunion'].includes(words[i].word)?accent:0);
    first=false;
    return {tags};
  },'es');
  assert.equal(actual,'No pago la reunión');
});

test('all accent-ambiguous forms in the Spanish verb table stay distinct',async()=>{
  const {languageData}=await import('../src/ai/proofbird.js');
  const {correction}=await import('../src/ai/proofread.js');
  const {verbs}=await languageData('es');
  const groups=new Map();
  for(const form of Object.keys(verbs)){
    const key=form.normalize('NFD').replace(/\p{M}/gu,'');
    if(!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(form);
  }
  let pairs=0;
  for(const forms of groups.values()){
    for(const a of forms) for(const b of forms) if(a!==b){
      assert.equal(correction(a,b,'es',verbs),null,a+' → '+b);
      pairs++;
    }
  }
  assert.ok(pairs>=1200);
});

test('skip immutable fragments and reuse only identical predictions in a single draft',async()=>{
  for (const language of ['fr','en','es']) {
    const frozen='> Texte cité sans modification.\n« livre »...\n`console.log()`\n'+'!'.repeat(1200);
    assert.equal(await proofread(frozen,()=>assert.fail('Unexpected inference'),language),frozen);
    let count=0;
    const predict=async()=>{ count++;return {tags:[]}; };
    const repeated='texte. texte. texte.';
    assert.equal(await proofread(repeated,predict,language),repeated);
    assert.equal(count,1);
    await proofread(repeated,predict,language);
    assert.equal(count,2,'a subsequent draft must run its own prediction');
  }
});

test('apply repeated agreement edits at each original offset and leave quoted copies intact',async()=>{
  const text='Les enfants joue. Les enfants joue.\n> Les enfants joue.\n📎 42...';
  const tag=data.labels.indexOf('$TRANSFORM_SUF__nt');
  let calls=0;
  const output=await proofread(text,async({ids,starts})=>{
    calls++;
    return {tags:starts.map(i=>ids[i]===data.vocab.joue?tag:0)};
  });
  assert.equal(output,'Les enfants jouent. Les enfants jouent.\n> Les enfants joue.\n📎 42...');
  assert.equal(calls,2,'one inference per distinct editable sentence, including its second pass');
});
