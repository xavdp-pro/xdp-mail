import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewedSuggestion} from '../src/ai/writing.js';

test('strip trailing placeholder signatures in three languages only on replies',()=>{
  const text='Hi Dana,\n\nI was wondering if Monday at 14:30 works for you? I still need to confirm my availability.';
  assert.equal(reviewedSuggestion('Monday at 14:30',text+'\n\nBest,  \n[Your Name]',{reply:true}),text);
  for (const sign of ['Cordialement,\n[Votre nom]', 'Atentamente,\n[Su nombre]', 'Saludos,\n[Tu firma]', '[Your signature]']) {
    assert.equal(reviewedSuggestion('Bonjour','Bonjour\r\n\r\n'+sign,{reply:true}),'Bonjour');
  }
  assert.equal(reviewedSuggestion('Name','Fill in [Your Name] here.',{reply:true}),'Fill in [Your Name] here.');
  assert.equal(reviewedSuggestion('Nom','Bonjour\n[Votre nom]'),'Bonjour\n[Votre nom]');
  assert.throws(()=>reviewedSuggestion('Name','[Your Name]',{reply:true}));
});

test('reject changes to amounts, times, dates, email addresses and links before review',()=>{
  for (const [source,output] of [
    ['Jeudi à 14h30','Jeudi à 14h00'],['El 13/03/2027','El 12/03/2027'],
    ['Cost 45 EUR','Cost 45 USD'],['-45 €','45 €'],['Save 10%','Save 10'],
    ['Call Dana','Call dana@example.test'],['Ask','Ask www.example.test'],
    ['Voir https://example.test/Order','Voir https://example.test/order'],
    ['45 € puis 50 €','50 € puis 45 €'],['Meeting at 14:30','Meeting confirmed'],
  ]) {
    for(const reply of [false,true]) assert.throws(()=>reviewedSuggestion(source,output,{reply}));
  }
  assert.equal(reviewedSuggestion('Ask for 45 €','Please pay 45 €.'),'Please pay 45 €.');
  assert.equal(reviewedSuggestion('Dana@domain.test','Ask Dana@domain.test.'),'Ask Dana@domain.test.');
});
