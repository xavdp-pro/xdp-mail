import {test} from 'node:test';
import assert from 'node:assert/strict';
import {usableModel} from '../src/ai/models.js';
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
