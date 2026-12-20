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
