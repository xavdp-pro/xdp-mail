import test from 'node:test';
import assert from 'node:assert/strict';
import {basicCorrection,correction,applyEdits} from '../src/ai/proofread.js';
test('grammar and spelling keep layout and voice',()=>{
 const source='Bonjour,\nJe vous envoi les document demander. Merci !';
 const expected='Bonjour,\nJe vous envoie les documents demandés. Merci !';
 assert.equal(correction(source,expected).text,expected);
 assert.equal(basicCorrection(source).text,expected);
 assert.equal(correction('Ils sont arriver','Ils sont arrivés').text,'Ils sont arrivés');
});
test('rejects paraphrases, inserted words, altered dates and contacts',()=>{
 for (const [a,b] of [['Je suis là','Je ne suis pas là'],['Merci beaucoup','Bien cordialement'],['Pour lundi','Pour mardi'],['30 €','31 €'],['à Paul','à Raul'],['à nom@test.fr','à nom@test.be'],['je vous envoi','je vous ai envoyé']]) assert.equal(correction(a,b),null);
});
test('applies changes to original text nodes without flattening markup',()=>{
 const node={data:'les document',replaceData(i,n,t){this.data=this.data.slice(0,i)+t+this.data.slice(i+n)}};
 const spans=[{node,start:0,end:12}];
 const edits=correction(node.data,'les documents').edits;
 assert.ok(applyEdits(spans,edits));
 assert.equal(node.data,'les documents');
});

test('English and Spanish preserve names, times, negations and commitments',()=>{
  for (const [lang,original,changed] of [
    ['en','Friday','Thursday'],['en','I can','I cannot'],['en','not','now'],
    ['en','Meet at 14:30','Meet at 15:30'],['en','Alice','Alicia'],
    ['es','el jueves','el viernes'],['es','mañana','mañanas'],['es','sí','si'],
    ['es','Presupuesto 45 €','Presupuesto 46 €'],['es','siempre','nunca'],
  ]) assert.equal(correction(original,changed,lang),null);
  assert.equal(correction('La reunion','La reunión','es').text,'La reunión');
  assert.equal(correction('She have','She has','en').text,'She has');
});

test('proofreading preserves names, technical references and file paths',()=>{
  for (const [lang,original,changed] of [
    ['fr','René','Rene'],['fr','Paris','paris'],
    ['fr','REF-document-123','REF-documents-123'],
    ['fr','Voir document.pdf','Voir documents.pdf'],
    ['fr','HTTP://document.fr','HTTP://documents.fr'],
    ['fr','D:\\document\\note','D:\\documents\\note'],
    ['en','work/example','works/example'],
    ['es','reunion.pdf','reunión.pdf'],
    ['es','reunion+ñ@correo.test','reunión+ñ@correo.test'],
  ]) assert.equal(correction(original,changed,lang),null,original);
  const original='📂 Les document.pdf et les document demander.\nJe vous envoi les fichier.';
  const result=basicCorrection(original);
  assert.equal(result.text,'📂 Les document.pdf et les documents demandés.\nJe vous envoie les fichiers.');
  for(const {at,from} of result.edits) assert.equal(original.slice(at,at+from.length),from);
});
