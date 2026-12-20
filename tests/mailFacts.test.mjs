import {test} from 'node:test';
import assert from 'node:assert/strict';
import {analyzeEmail,buildMorningBriefing} from '../src/ai/localAi.js';

const analyze=text=>analyzeEmail({text},{enabled:false});
for(const [lang,text,date,amount] of [
  ['FR','Merci de confirmer les 45 € avant samedi.','samedi','45 €'],
  ['EN','Please confirm $1,200.50 by January 12, 2027.','January 12, 2027','$1,200.50'],
  ['ES','Por favor, confirma 1234,50 EUR antes del 12 de marzo de 2027.','12 de marzo de 2027','1234,50 EUR']
]){
  test(lang+' extracts the full amount, date and request without a writing model',async()=>{
    const result=await analyze(text);
    assert.equal(result.mode,'rules-only');
    assert.deepEqual(result.amounts,[amount]);
    assert.deepEqual(result.dates,[date]);
    assert.equal(result.priority,'action');
    assert.equal(buildMorningBriefing([{snippet:text}]).toReply.length,1);
  });
}
test('currency symbols, negative values and grouping survive without conversion',async()=>{
  for(const amount of ['€45','1\u202f250,45 €','1.200,35 EUR','1234567 USD','£9999.99','-32,15 €','USD 3,400.10','-$9.50','GBP 900','USD -99.95','−1 234,56 EUR','- 45 €','75 euros','100$']){
    assert.deepEqual((await analyze('Total '+amount+'.')).amounts,[amount]);
  }
});
test('do not report fragments of ambiguous numbers or identifiers',async()=>{
  for(const bad of ['ID123 EUR','1,2,34 EUR','1.2300 EUR','5 EUROPE','GBP 10.5577','45\nEUR','10.00.30 EUR','reference_15 USD','1 23 USD','€1 23','USD 3,500.004']){
    assert.deepEqual((await analyze(bad)).amounts,[],bad);
  }
});
test('calendar phrases are preserved as written and deduplicated',async()=>{
  for(const date of ['31 décembre 2026','5 août','12/03/2027','2027-01-09','14 February 2027','June 2nd, 2027','tomorrow','Wednesday','domingo','mañana','miércoles','2 de abril','sábado']){
    assert.deepEqual((await analyze(date+' / '+date)).dates,[date]);
  }
  assert.deepEqual((await analyze('May I have the invoice tomorrow?')).dates,['tomorrow']);
});
test('mixed-language briefing sorts requests and newsletters without changing read mail',()=>{
  const snippets=['Action required','Acción requerida','Action requise','Could you send the invoice','Puedes confirmar el pago','Merci de répondre','Unsubscribe','Cancelar la suscripción','Se désabonner','Project notes'];
  const messages=snippets.map((snippet,uid)=>({uid,snippet}));
  messages.push({uid:10,read:true,snippet:'urgent'});
  const briefing=buildMorningBriefing(messages);
  assert.equal(briefing.total,10);
  assert.deepEqual(['urgent','toReply','noise','info'].map(k=>briefing[k].map(m=>m.uid)),[[0,1,2],[3,4,5],[6,7,8],[9]]);
});
test('dates remain literal and counts stay bounded',async()=>{
  assert.deepEqual((await analyze('31/31/2026 or 2027-15-44')).dates,[]);
  assert.deepEqual((await analyze('12/31/2027 and 31/12/2027')).dates,['12/31/2027','31/12/2027']);
  assert.deepEqual((await analyze('45 €, 45 €, 10 USD, 22 EUR, 50 €, 900 €')).amounts,['45 €','10 USD','22 EUR','50 €']);
  assert.deepEqual((await analyze('lunes, Monday, lundi, LUNES, viernes, domingo')).dates,['lunes','Monday','lundi','viernes']);
});
