import test from 'node:test';
import assert from 'node:assert/strict';
import {compareWording,quotedRequest,reviewedSuggestion} from '../src/ai/writing.js';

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
  assert.equal(reviewedSuggestion('Ask for 45 €','Please pay 45 €.',{reply:true}),'Please pay 45 €.');
  assert.equal(reviewedSuggestion('Dana@domain.test','Ask Dana@domain.test.'),'Ask Dana@domain.test.');
});

test('tentative availability must survive rewriting and reply generation',()=>{
  const examples=[
    ['Demander à Camille si jeudi à 14h30 convient. Ma disponibilité reste à confirmer.',
     'Bonjour Camille,\n\nJe suis disponible jeudi à 14h30. Disponibilité à confirmer.\n\nMerci !',
     'Jeudi à 14h30 convient-il ? Ma disponibilité reste à confirmer.'],
    ['Ask Dana whether Monday at 14:30 works. I still need to confirm my availability.',
     'I’m available Monday at 14:30. I still need to confirm.',
     'Does Monday at 14:30 work? I still need to confirm my availability.'],
    ['Pregunta a Ana si el martes a las 16:00 le viene bien. Mi disponibilidad está por confirmar.',
     'Estaré disponible el martes a las 16:00. Mi disponibilidad está por confirmar.',
     '¿Te viene bien el martes a las 16:00? Mi disponibilidad está por confirmar.']
  ];
  for(const [source,unsafe,safe] of examples){
    for(const reply of [true,false]){
      assert.throws(()=>reviewedSuggestion(source,unsafe,{reply}),/réserve/);
      assert.throws(()=>reviewedSuggestion(source,safe.split('?')[0],{reply}),/réserve/);
      assert.equal(reviewedSuggestion(source,safe,{reply}),safe);
    }
  }
});

test('reject reversed payments and changed deadlines even if the amount is unchanged',()=>{
  for(const [source,output] of [
    ['Ne payez pas avant jeudi.', 'Payez avant jeudi.'],
    ['Do not pay the 45 EUR invoice before Thursday.', 'Please ensure the payment of the 45 EUR invoice is made before Thursday.'],
    ['No pague antes del jueves.', 'Pague antes del jueves.'],
    ['Do not pay before Thursday.', 'Do not pay after Thursday.'],
    ['Ne payez pas jeudi.', 'Ne payez pas vendredi.'],
    ['No pague mañana.', 'No pague hoy.'],
    ['You can’t pay today.', 'You can pay today.'],
    ['I cannot attend.', 'I can attend.']
  ])for(const reply of [false,true])assert.throws(()=>reviewedSuggestion(source,output,{reply}),/négation/);
  const valid='Please do not pay before Thursday.';
  assert.equal(reviewedSuggestion('Don’t pay before Thursday.',valid),valid);
  assert.equal(reviewedSuggestion('Noel','Noel'),'Noel');
});

test('rewriting preserves questions while reply instructions can request new questions',()=>{
  for(const [source,output] of [
    ['Tu peux me renvoyer le devis vendredi ?', 'Je peux vous transmettre le devis vendredi.'],
    ['¿Puedes reenviarme el presupuesto el viernes?', 'Puedo reenviarte el presupuesto el viernes.'],
    ['Can you resend the quote?', 'I can resend the quote.']
  ])assert.throws(()=>reviewedSuggestion(source,output),/question/);
  assert.equal(reviewedSuggestion('Ask if Monday works','Does Monday work?',{reply:true}),'Does Monday work?');
});

test('highlight lost actions and new text while preserving whitespace and repeated words',()=>{
  const before='Les enfants jouent dans le jardin.\nTrès  bien !';
  const after='Les enfants sont présents dans le jardin.\nTrès très bien !';
  const {old,next}=compareWording(before,after);
  assert.equal(old.map(p=>p.text).join(''),before);
  assert.equal(next.map(p=>p.text).join(''),after);
  assert.deepEqual(old.filter(p=>p.changed).map(p=>p.text),['jouent']);
  assert.deepEqual(next.filter(p=>p.changed).map(p=>p.text),['sont','présents','très']);
});

test('reject lost actions and new commitments in rewrites, including short drafts',()=>{
  for(const [input,output] of [
    ['She works in London.', 'She is based in London.'],
    ['Elle travaille à Londres.', 'Elle est basée à Londres.'],
    ['Trabaja en Londres.', 'Es un placer presentarte en Londres.'],
    ['Les enfants jouent dans le jardin.', 'Les enfants sont actifs dans le jardin.'],
    ['Los niños juegan en el jardín.', 'Los niños están en el jardín.'],
    ['Merci de signer le contrat.', 'Merci de lire le contrat.'],
    ['Can you cancel my order?', 'Could you check my order?'],
    ['Le enviaré el informe mañana.', 'El informe estará disponible mañana.'],
    ['Please review the contract.', 'Please sign the contract.'],
    ['Ask for 45 €','Please pay 45 €.'],
    ['Le client souhaite reporter le rendez-vous.', 'Le client veut reporter l’appoint.'],
    ['Nous avons reçu votre paiement.', 'Nous avons confirmé la réception de votre paiement.'],
    ['Send the quote and cancel the order.', 'Cancel the quote and send the order.'],
    ['Envoyez le devis à joue@example.test.', 'Écrivez à joue@example.test.']
  ])assert.throws(()=>reviewedSuggestion(input,output),/action/);
});

test('accept inflections, common alternatives, passive receipts and reply instructions',()=>{
  for(const [input,output] of [
    ['Je vous enverrai le rapport demain.', 'Je vous transmettrai le rapport demain.'],
    ['She works in London.', 'She is employed in London.'],
    ['The children are playing.', 'The children are engaged in play.'],
    ['Ya hemos recibido su pago.', 'El pago ha sido recibido correctamente.'],
    ['Le rendez-vous est jeudi.', 'Notre rendez-vous est jeudi.'],
    ['Merci de payer jeudi.', 'Veuillez effectuer le paiement jeudi.'],
    ['Puede aplazar la cita.', 'Puede posponer la cita.'],
    ['Please check the assignment.', 'Please review the assignment.'],
    ['Voici https://example.test/sign', 'Voir https://example.test/sign']
  ])assert.equal(reviewedSuggestion(input,output),output);
  assert.equal(reviewedSuggestion('Ask if Monday works','Does Monday suit you?',{reply:true}),'Does Monday suit you?');
});

test('retain refusals, acceptances and payment holds in generated replies',()=>{
  for(const [input,output] of [
    ["Ask Dana to hold the payment.","I've asked Dana to hold the payment."],
    ["Demander de suspendre le paiement.","J’ai demandé de suspendre le paiement."],
    ["Pedir que suspenda el pago.","He pedido que suspenda el pago."],
    ["Decline the quote.","I decline the quote. Can we negotiate?"],
    ["Refuser le devis.","Je refuse le devis. Quel est votre dernier prix ?"],
    ["Aceptar el presupuesto.","¿Acepto el presupuesto?"],
    ["Accept the quote.","Thank you for accepting the quote."],
    ["Accepter le devis.","Je suis prêt à accepter le devis."],
    ["Aceptar el presupuesto.","Gracias por aceptar el presupuesto."],
    ["Accept the quote.","I am unable to accept the quote."],
    ["Accepter le devis.","Il est impossible d’accepter le devis."],
    ["Aceptar el presupuesto.","Me resulta imposible aceptar el presupuesto."],
    ["Refuser le devis de 450 EUR.","J’accepte le devis de 450 EUR."],
    ["Politely decline the quote for 450 EUR.","I approve the quote for 450 EUR."],
    ["Rechazar el presupuesto de 450 EUR.","Acepto el presupuesto de 450 EUR."],
    ["Accepter le devis de 450 EUR.","Je refuse le devis de 450 EUR."],
    ["Accept the quote for 450 EUR.","I decline the quote for 450 EUR."],
    ["Aceptar el presupuesto de 450 EUR.","Rechazo el presupuesto de 450 EUR."],
    ["Demander de suspendre le paiement de 45 EUR.","Merci de procéder au paiement de 45 EUR."],
    ["Ask Dana to hold the payment of 45 EUR.","Please proceed with the payment of 45 EUR."],
    ["Pedir que suspenda el pago de 45 EUR.","Proceda con el pago de 45 EUR."],
    ["Je vous remercie pour le devis.","Je vous remercie et j’accepte le devis."],
    ["Thank them for the quote.","Thanks for the quote. I accept it."],
    ["Dar las gracias por el presupuesto.","Gracias, acepto el presupuesto."],
    ["Demander de suspendre le paiement de 45 EUR.","Le paiement de 45 EUR a été suspendu."],
    ["Ask Dana to hold the payment of 45 EUR.","I have put the payment of 45 EUR on hold."],
    ["Pedir que suspenda el pago de 45 EUR.","He suspendido el pago de 45 EUR."]
  ]) {
    for(const reply of [true,false]) assert.throws(()=>reviewedSuggestion(input,output,{reply}),undefined,input);
  }
  for(const [input,output] of [
    ["Ask whether Dana accepts the quote.","Dana, do you accept the quote?"],
    ["Refuser le devis de 450 EUR.","Je refuse le devis de 450 EUR."],
    ["Decline the quote for 450 EUR.","I decline the quote for 450 EUR."],
    ["Aceptar el presupuesto de 450 EUR.","Acepto el presupuesto de 450 EUR."],
    ["Suspendre le paiement.","Merci de suspendre le paiement."],
    ["Ask Dana to hold the payment.","Dana, please put the payment on hold."],
    ["Pedir que suspenda el pago.","Por favor, suspenda el pago."],
    ["Please hold a meeting.","Could you host a meeting?"],
    ["See https://example.test/approve","Visit https://example.test/approve"]
  ]) {
    assert.equal(reviewedSuggestion(input,output,{reply:true}),output);
  }
});

test('reject unsolicited first-person promises and retain explicit instructions',()=>{
  for(const [input,output] of [
    ["Remercier pour le devis.","Merci pour le devis. Je suis disponible pour en discuter."],
    ["Thank them for the quote.","Thanks for the quote. I'm available to discuss it."],
    ["Agradecer el presupuesto.","Gracias por el presupuesto. Estoy disponible para hablar."],
    ["Demander à Camille d’envoyer le dossier.","Camille, je vous enverrai le dossier."],
    ["Ask Dana to send the file.","Dana, I'll send you the file."],
    ["Pedir a Ana que envíe el informe.","Ana, enviaré el informe."],
    ["Demander si le contrat est prêt.","Je signerai le contrat."],
    ["Ask if the contract is ready.","I will sign the contract."],
    ["Preguntar si el contrato está listo.","Firmaré el contrato."],
    ["Demander le montant du paiement.","Je paierai le montant."],
    ["Ask about the payment.","I'll pay the amount."],
    ["Preguntar por el pago.","Pagaré el importe."],
    ["Accepter le devis.","J’accepte le devis. Je vous enverrai un acompte."],
    ["Accept the quote.","I accept the quote. I will pay a deposit."],
    ["Aceptar el presupuesto.","Acepto el presupuesto. Pagaré un anticipo."],
    ["Demander si jeudi convient.","Je serai disponible jeudi."],
    ["Ask if Thursday works.","I can make it Thursday."],
    ["Preguntar si el jueves viene bien.","Puedo asistir el jueves."]
  ]) {
    for(const reply of [true,false]) assert.throws(()=>reviewedSuggestion(input,output,{reply}),/engagement/,input);
  }
  for(const [input,output] of [
    ["Dire que je suis disponible jeudi.","Je serai disponible jeudi."],
    ["Say I am available Thursday.","I'm free Thursday."],
    ["Decir que estoy disponible el jueves.","Estaré disponible el jueves."],
    ["Demander à Camille d’envoyer le dossier.","Camille, pouvez-vous envoyer le dossier ?"],
    ["Ask Dana to send the file.","Dana, could you send the file?"],
    ["Pedir a Ana que envíe el informe.","Ana, ¿puedes enviar el informe?"],
    ["Dire que je signerai le contrat.","Je signerai le contrat."],
    ["Tell them I'll pay the deposit.","I will pay the deposit."],
    ["Decir que enviaré el informe.","Enviaré el informe."],
    ["Ask when they are available.","When are you available?"],
    ["Ask if Dana can pay.","Can you pay, Dana?"],
    ["Demander une confirmation.","Merci de confirmer."]
  ]) {
    assert.equal(reviewedSuggestion(input,output,{reply:true}),output);
  }
});

test('reject copied reply instructions and missing questions',()=>{
  for (const [input,output] of [
    ['Demander à Camille de suspendre le paiement.', 'Demander à Camille de suspendre le paiement.'],
    ['Ask Dana to send the file.', 'ASK DANA TO SEND THE FILE'],
    ['Pedir a Ana que suspenda el pago.', 'Pedir a Ana que suspenda el pago.'],
    ['Demander si jeudi convient.', 'Merci pour jeudi.'],
    ['Ask whether Thursday works. I still need to confirm my availability.', 'I still need to confirm my availability for Thursday.'],
    ['Pregunta si el jueves viene bien.', 'Gracias por el jueves.']
  ]) assert.throws(()=>reviewedSuggestion(input,output,{reply:true}),/consigne/,input);
  for (const [input,output] of [
    ['Demander si jeudi convient.', 'Je voudrais savoir si jeudi vous convient.'],
    ['Ask whether Thursday works.', 'Let me know if Thursday works.'],
    ['Pregunta si el jueves viene bien.', 'Quisiera saber si el jueves viene bien.'],
    ['Merci pour votre retour.', 'Merci pour votre retour.']
  ]) assert.equal(reviewedSuggestion(input,output,{reply:true}),output);
});

test('direct replies preserve who makes a decision and whether it is conditional',()=>{
  for (const [source,output] of [
    ["Demander à Camille de suspendre le paiement.","Je vous suggère de demander à Camille de suspendre le paiement."],
    ["Ask Dana to hold the payment.","I recommend asking Dana to hold the payment."],
    ["Pedir a Ana que suspenda el pago.","Te recomendaría que Ana contacte a su banco para que suspenda el pago."],
    ["Demander à Camille de suspendre le paiement.","Je demanderai à Camille de suspendre le paiement."],
    ["Ask Dana to hold the payment.","I will ask Dana to hold the payment."],
    ["Pedir a Ana que suspenda el pago.","Pediré a Ana que suspenda el pago."],
    ["Je refuse le devis.","Vous refusez le devis."],
    ["I accept the quote.","You accept the quote."],
    ["Acepto el presupuesto.","Aceptas el presupuesto."],
    ["Please accept my apologies.","I accept your apologies."],
    ["Refuser le devis.","Merci de refuser le devis."],
    ["Refuser poliment le devis.","Vous refusez le devis."],
    ["Décliner la proposition.","Elle décline la proposition."],
    ["Decline the quote.","Thank you for declining the quote."],
    ["Politely decline the quote.","Please decline the quote."],
    ["Reject the proposal.","She rejected the proposal."],
    ["Rechazar el presupuesto.","Gracias por rechazar el presupuesto."],
    ["Rechazar educadamente el presupuesto.","Ella rechaza el presupuesto."],
    ["Declinar la propuesta.","Su equipo debe declinar la propuesta."],
    ["Accepter poliment le devis.","Merci d’accepter le devis."],
    ["Please accept the quote.","Thanks for accepting the quote."],
    ["Aceptar formalmente el presupuesto.","Gracias por aceptar el presupuesto."],
    ["Accepter le devis.","Si j’accepte le devis, je vous préviens."],
    ["Accept the quote.","If I accept the quote, I will let you know."],
    ["Aceptar el presupuesto.","Si acepto el presupuesto, avisaré."],
    ["Refuser le devis.","Je refuse de refuser le devis."],
    ["Decline the quote.","I refuse to decline the quote."],
    ["Rechazar el presupuesto.","Me niego a rechazar el presupuesto."]
  ]) assert.throws(()=>reviewedSuggestion(source,output,{reply:true}),undefined,output);
  for (const [source,output] of [
    ["Suggest a meeting.","I suggest a meeting."],
    ["Please accept my apologies.","Please accept my sincere apologies."],
    ["Veuillez accepter mes excuses.","Veuillez accepter mes sincères excuses."],
    ["Refuser le devis.","Bonjour, je refuse le devis."],
    ["Décliner la proposition.","Nous déclinons votre proposition."],
    ["Decline the quote.","I respectfully decline your quote."],
    ["Politely decline the quote.","We politely decline your quote."],
    ["Reject the proposal.","I reject the proposal."],
    ["Rechazar el presupuesto.","Rechazo su presupuesto."],
    ["Declinar la propuesta.","Declinamos su propuesta."],
    ["Accepter le devis.","J’accepte le devis."],
    ["Accept the quote.","I accept the quote."],
    ["Aceptar el presupuesto.","Aceptamos el presupuesto."],
    ["Ask if Dana declined the quote.","Dana, did you decline the quote?"],
    ["Demander si elle refuse le devis.","Est-ce que vous refusez le devis ?"],
    ["Pregunta si Ana rechaza el presupuesto.","¿Ana rechaza el presupuesto?"]
  ]) assert.equal(reviewedSuggestion(source,output,{reply:true}),output);
});

test('direct replies retain the object and scope of a decision',()=>{
  for(const [source,output] of [
    ["Accept the quote for 450 EUR.","I accept that the quote for 450 EUR is being considered."],
    ["Accepter le devis de 450 EUR.","J’accepte que le devis de 450 EUR soit étudié."],
    ["Aceptar el presupuesto de 450 EUR.","Acepto que el presupuesto de 450 EUR está en estudio."],
    ["Rechazar educadamente el presupuesto de 450 EUR.","Rechazo cortés al presupuesto de 450 EUR."],
    ["Politely decline the quote for 450 EUR.","I decline the quote for 450 EUR and would appreciate clarification on the next steps."],
    ["Accepter le devis.","J’accepte la facture."],
    ["Accept the quote.","I accept the invoice."],
    ["Aceptar el presupuesto.","Acepto la factura."],
    ["Merci. J’accepte le devis.","J’accepte le contrat."],
    ["Decline the request for a refund.","I decline the payment."],
    ["Rechazar el cambio de fecha.","Rechazo la entrega."],
    ["Accepter le devis.","J’accepte l’annulation du devis."],
    ["Accept the invitation.","I accept the cancellation of the invitation."],
    ["Aceptar el presupuesto.","Acepto el cambio del presupuesto."],
    ["Accepter la livraison de vendredi.","J’accepte la modification de la livraison de vendredi."],
    ["Accept the quote.","Thank you for the quote. I accept the contract."],
    ["Accepter le devis.","Merci pour le devis. J’accepte."],
    ["Rechazar el presupuesto.","Gracias por el presupuesto. Rechazo la solicitud."]
  ]) assert.throws(()=>reviewedSuggestion(source,output,{reply:true}),undefined,output);
  for(const [source,output] of [
    ["Accepter le devis de 450 EUR.","J’accepte votre devis de 450 EUR."],
    ["Refuser la modification du contrat.","Je refuse de modifier le contrat."],
    ["Accept the quote.","Thanks. I accept your quote."],
    ["Politely decline the quote.","I respectfully decline the quote."],
    ["Decline the request for a refund.","I decline your refund request."],
    ["Aceptar la entrega del viernes.","Acepto la entrega del viernes."],
    ["Rechazar el cambio de fecha.","Rechazo el cambio de fecha."],
    ["Accepter que le devis soit étudié.","J’accepte que le devis soit étudié."],
    ["Accept that the contract is final.","I accept that the contract is final."],
    ["Aceptar que el contrato es definitivo.","Acepto que el contrato es definitivo."],
    ["Thank Dana for the quote.","Thank you for the quote, Dana."],
    ["Ask if Dana accepts the quote.","Dana, do you accept the quote?"]
  ]) assert.equal(reviewedSuggestion(source,output,{reply:true}),output);
});

test('keep calendar months, time periods, currencies and scales even when all digits match',()=>{
  const changed=[
    ['Le 10 juin','Le 10 juillet'],['Le 3 févr.','Le 3 avril'],['En juin','En juillet'],
    ['At 9 am','At 9 pm'],['9:30 p.m.','9:30'],['On May 2','On June 2'],
    ['El 10 de mayo','El 10 de junio'],['En 3 días','En 3 meses'],['En un mes','En un año'],
    ['50 euros','50 dollars'],['50 dólares','50 euros'],['2 million','2 billion'],
    ['Pendant 4 heures','Pendant 4 minutes'],['By noon','By midnight'],['9 UTC','9 GMT']
  ];
  const valid=[
    ['Le 3 févr.','Le 3 février'],['9:30 p.m.','9:30 PM'],['On June 4','On 4 June'],
    ['En 3 dias','En 3 días'],['Mes documents','Les documents'],['An invoice','The invoice'],
    ['Le montant est de 45 euros','45 euros'],['En un año','En un año.']
  ];
  for(const reply of [false,true]){
    for(const [a,b] of changed){
      assert.throws(()=>reviewedSuggestion(a,b,{reply}),/une unité/,a);
      assert.throws(()=>reviewedSuggestion(b,a,{reply}),/une unité/,b);
    }
    for(const [a,b] of valid)assert.equal(reviewedSuggestion(a,b,{reply}),b);
  }
});

test('rewrites and guided replies preserve quoted passages and code verbatim',()=>{
  for (const [source,output] of [
    ['Elle dit « rouge ».','Elle dit « vert ».'],
    ['He said “red”.','He said “green”.'],
    ['Cita «rojo».','Cita «verde».'],
    ['« Un « détail » important »','« Un « détail » banal »'],
    ['She said "red\nblue".','She said "red\nwhite".'],
    ["Cita 'verde'.","Cita 'rojo'."],
    ['“Dana” then “Alex”','“Alex” then “Dana”'],
    ['« Oui »','Oui'],
    ['Texto libre','Texto “libre”'],
    ['Hello\n> Original','Hello\n> Altered'],
    ['Use `foo`','Use `bar`'],
    ['Code\n```\nred\n```','Code\n```\nblue\n```']
  ]) for(const reply of [false,true]) assert.throws(()=>reviewedSuggestion(source,output,{reply}));
  for(const [source,output] of [
    ["C'est « rouge ».","C'est bien « rouge »."],
    ["It's “red”.","It's really “red”."],
    ['Dice «rojo».','Ella dice «rojo».'],
    ["Dana's note.","Here's Dana's note."]
  ]) for(const reply of [false,true]) assert.equal(reviewedSuggestion(source,output,{reply}),output);
});

test('formal quoted requests retain exact quoted words and the requested action',()=>{
  function review(source,output,lang='es'){
    const request=quotedRequest(source,lang);
    assert.ok(request);
    return reviewedSuggestion(source,output,{request});
  }
  const es='Conserva la etiqueta «carpeta azul» para el 10 de junio.';
  const en='Please keep the label “blue folder” for June 10.';
  assert.equal(review(es,'Por favor, conserve la etiqueta "carpeta azul" para el 10 de junio.'),
    'Por favor, conserve la etiqueta «carpeta azul» para el 10 de junio.');
  assert.equal(review(en,'Please retain the label "blue folder" for June 10.','en'),
    'Please retain the label “blue folder” for June 10.');
  assert.equal(review('Envía el documento «cuenta verde» antes del 20 de agosto.',
    'Por favor, envíe el documento «cuenta verde» antes del 20 de agosto.'),
    'Por favor, envíe el documento «cuenta verde» antes del 20 de agosto.');
  assert.equal(review('Confirma la recepción de «Factura A» por 450 EUR.',
    'Por favor, confirme la recepción de la "Factura A" por 450 EUR.'),
    'Por favor, confirme la recepción de la «Factura A» por 450 EUR.');
  assert.throws(()=>review('Mantén el título «Informe final» para el lunes.',
    'Por favor, redacte el título «Informe final» para el lunes.'));
  assert.throws(()=>review(es,'Por favor, conserve la etiqueta "Carpeta azul" para el 10 de junio.'));
  assert.throws(()=>review(es,'Por favor, conserve la etiqueta "carpeta azul" para el 11 de junio.'));
  assert.throws(()=>review(es,'El compromiso está formalizado bajo la etiqueta «carpeta azul» para el 10 de junio.'));
  assert.throws(()=>review(en,'I kept the label “blue folder” for June 10.','en'));
  assert.throws(()=>review(en,'Please remove the label “blue folder” for June 10.','en'));
  for(const sample of ['Si puedes, envía «A».','Envía «A» si puedes.','¿Envía «A»?',
    'Envía «A» y confirma.','Envía «A» o «B».','Confirma la fecha.','Dice «sí».'])
    assert.equal(quotedRequest(sample,'es'),null);
});
