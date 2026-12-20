import test from 'node:test';
import assert from 'node:assert/strict';
import {correction} from '../src/ai/proofread.js';
import {chunks,languageData,proofread} from '../src/ai/proofbird.js';

test('proofreading cannot turn a conditional promise into a firm one or change an amount',async()=>{
  for(const [language,cases] of Object.entries({
    fr:[['Je paierais demain','Je paierai demain'],['Je vous enverrai le devis','Je vous enverrais le devis'],
      ['Je serai présent','Je serais présent'],['Je confirme','Je confirmé'],['Je signe','Je signé'],
      ['cent euros','cent heures'],['dans deux mois','dans deux fois'],['mille euros','ville euros']],
    en:[['I will pay','I wills pay'],['we can pay','we cans pay'],['five hundred','five hundreds'],
      ['I cannot pay','I cannots pay']],
    es:[['No acepto el presupuesto','No aceptamos el presupuesto'],['Le confirmamos la entrega','Le confirmo la entrega'],
      ['No puedo pagar','No pueden pagar'],['Si pagamos','Si pagas'],
      ['Acepto. pago','Acepto. paga'],['mi pago','mi pagos']]
  })){
    const model=await languageData(language);
    for(const [a,b] of cases){
      assert.equal(correction(a,b,language,model.verbs,model.labels),null,a+' → '+b);
      assert.equal(correction(b,a,language,model.verbs,model.labels),null,b+' → '+a);
    }
  }
});

test('Spanish agreement needs evidence for the proposed subject',async()=>{
  const {verbs,labels}=await languageData('es');
  for(const [a,b] of [['Nosotros necesita ayuda','Nosotros necesitamos ayuda'],['Yo no tiene tiempo','Yo no tengo tiempo'],
    ['Los niños juega','Los niños juegan'],['La reunion','La reunión']]){
    assert.equal(correction(a,b,'es',verbs,labels)?.text,b);
  }
  for(const prefix of ['','Nosotros. ','Nosotros, ','Ella ','Yo ','No ']){
    assert.equal(correction(prefix+'acepto',prefix+'aceptamos','es',verbs,labels),null);
  }
});

test('a rejected change of speaker does not suppress nearby spelling fixes',async()=>{
  const data=await languageData('es');
  const source='No acepto la reunion.';
  const tags=[...chunks(source,data)][0].words.map(({word})=>word==='acepto'?
    data.labels.indexOf('$TRANSFORM_VERB_P1S_P1P'):word==='reunion'?data.labels.indexOf('$TRANSFORM_DIA_1ó'):0);
  assert.equal(tags.filter(n=>n>0).length,2);
  let first=true;
  const output=await proofread(source,async({starts})=>{
    const result={tags:first?tags:starts.map(()=>0)};
    first=false;
    return result;
  },'es');
  assert.equal(output,'No acepto la reunión.');
});
