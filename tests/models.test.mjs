import {test} from 'node:test';
import assert from 'node:assert/strict';
import {recommendations,usableModel} from '../src/ai/models.js';
const installed={downloaded:true,blockedReason:''};
const blocked={downloaded:true,blockedReason:'RAM'};
test('installed compatible preference wins',()=>{
 assert.equal(usableModel({models:{small:installed,large:installed},recommendedModelId:'large'},'small'),'small');
});
test('use installed model after RAM drop or missing download',()=>{
 for(const large of [blocked,{downloaded:false,blockedReason:''}])
   assert.equal(usableModel({models:{small:installed,large}},'large'),'small');
});
test('no installed compatible model means rules only',()=>{
 assert.equal(usableModel({models:{small:blocked,large:blocked}},'large'),null);
 assert.equal(usableModel({},'small'),null);
});

test('proofreading and writing recommendations require separate compatibility checks',()=>{
  const models={'proofbird-fr':installed,'proofbird-en':blocked,'proofbird-es':{downloaded:true},writer:installed};
  const status={models,recommendedModelId:'writer'};
  assert.deepEqual(recommendations(status,'fr'),{proof:'proofbird-fr',writer:'writer'});
  for(const lang of ['en','es'])assert.deepEqual(recommendations(status,lang),{proof:null,writer:'writer'});
  assert.equal(usableModel(status,'proofbird-fr'),'writer');
  assert.equal(recommendations({...status,recommendedModelId:'proofbird-fr'},'fr').writer,null);
  assert.equal(recommendations({...status,recommendedModelId:'missing'},'fr').writer,null);
  assert.equal(recommendations({...status,models:{...models,writer:blocked}},'fr').writer,null);
  assert.deepEqual(recommendations({...status,available:false},'fr'),{proof:null,writer:null});
  assert.equal(usableModel({...status,available:false},'writer'),null);
});
