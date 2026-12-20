import test from 'node:test';
import assert from 'node:assert/strict';
import {splitDraft} from '../src/ai/draftText.mjs';
import {basicCorrection,correction} from '../src/ai/proofread.js';
import {proofread} from '../src/ai/proofbird.js';

test('plain text signatures, replies and forwards preserve offsets and line endings',()=>{
  const body='📬 Je vous envoi les fichier jeudi à 14h30.';
  for(const marker of ['-- ','--','-----Original Message-----','---------- Forwarded message ---------',
    '-----Message d’origine-----','-----Mensaje original-----','-----Mensaje reenviado-----',
    'Begin forwarded message:', 'Début du message transféré :','Inicio del mensaje reenviado:',
    'On 3 March 2026, Dana wrote:', 'Le 3 mars, Camille a écrit :','El 3 de marzo, Ana escribió:',
    'From: Dana\r\nSent: Monday','De : Camille\nEnvoyé : jeudi','De: Ana\nEnviado el: jueves',
    'On Tue, 3 Mar 2026 at 10:00, Dana\n<dana@example.test> wrote:']){
    const tail='  \r\n\r\n'+marker+'\r\nJe ne confirme pas le montant de 45 €. Les document demander.';
    const original=body+tail;
    assert.deepEqual(splitDraft(original),{body,tail});
    const result=basicCorrection(original);
    assert.equal(result.text,'📬 Je vous envoie les fichiers jeudi à 14h30.'+tail);
    for(const {at,from} of result.edits)assert.equal(original.slice(at,at+from.length),from);
    assert.equal(correction(original,original.replace('Les document','Les documents')),null);
  }
  for(const text of ['Le client a écrit ce texte.','On Monday we wrote a note.', 'El cliente escribió ayer.',
    'From: London\nPlease confirm.', 'Budget -- 45 EUR', 'Les enfants joue.\n---\nLes enfants joue.'])
    assert.deepEqual(splitDraft(text),{body:text,tail:''});
});

test('Proofbird never receives a recognized pasted thread, including a short adjacent sentence',async()=>{
  for(const lang of ['fr','en','es']){
    const tail='\n-- \nPrivate reference 45 EUR. We have not confirmed the date.';
    const calls=[];
    const capture=async input=>{calls.push(input);return {tags:[]};};
    const body='Bonjour à tous';
    await proofread(body,capture,lang);
    const expected=calls.splice(0);
    assert.ok(expected.length);
    assert.equal(await proofread(body+tail,capture,lang),body+tail);
    assert.deepEqual(calls,expected);
    assert.equal(await proofread(tail,()=>assert.fail('signature-only inference'),lang),tail);
  }
});

test('nested and multiline quotations protect their contents during correction',()=>{
  for (const quote of ['« Je vous envoi « ceci » avec plaisir. »','"Je vous envoi\nceci."']) {
    const source='Je vous envoi les fichiers. '+quote;
    assert.equal(basicCorrection(source).text,'Je vous envoie les fichiers. '+quote);
    assert.equal(correction(source,source.replaceAll('envoi','envoie')),null);
  }
});
