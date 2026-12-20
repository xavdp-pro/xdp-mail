// A small, auditable vocabulary for rewrites. The interface locale need not match
// the draft. Keep inflections and common equivalents together, without stemming
// unrelated words (e.g. "assignment" must not be interpreted as "sign").
const actions = new Map();
for (const [family, forms] of Object.entries({
  work: [
    'work works worked working employed',
    'travail travaille travailles travaillons travaillez travaillent travaillait travailler travaillé',
    'trabajo trabaja trabajas trabajamos trabajan trabajaba trabajar trabajando'
  ],
  play: [
    'play plays played playing',
    'joue joues jouons jouez jouent jouait jouaient jouer joué',
    'juego juegas juega juegan jugamos jugar jugando jugaban'
  ],
  send: [
    'send sends sent sending resend resends resent resending forward forwarded forwarding',
    'envoi envoie envoies envoyons envoyez envoient envoyer enverrai enverrons envoyé envoyée renvoyer renvoie renvoyez transmettre transmets transmettons transmettrai transmettrons transmettez transmis adresser adressez',
    'envío envía envían envíe enviar enviaré enviaremos enviamos enviado enviarle enviarme enviarte enviarles reenviar reenvía reenvíe reenviarme reenviarte reenviarle remitir remitiré'
  ],
  receive: [
    'receive receives received receiving receipt',
    'reçois reçoit recevons recevez reçoivent recevoir reçu reçue réception',
    'recibo recibe reciben recibir recibido recibida recibimos recepción'
  ],
  sign: [
    'sign signs signed signing',
    'signer signe signez signons signé signée',
    'firmar firma firme firman firmamos firmado firmada'
  ],
  cancel: [
    'cancel cancels canceled cancelled canceling cancelling cancellation',
    'annuler annule annulez annulons annulé annulée annulation résilier résiliation',
    'cancelar cancela cancele cancelado cancelada cancelación anular anule anulación'
  ],
  postpone: [
    'postpone postponed postponing postponement defer deferred delay delayed',
    'reporter reporte reportez reporté reportée repousser différer',
    'aplazar aplazado aplazada posponer pospuesto pospuesta postergar'
  ],
  confirm: [
    'confirm confirms confirmed confirming confirmation',
    'confirme confirmez confirmons confirmer confirmé confirmée',
    'confirmo confirma confirme confirmar confirmado confirmada confirmación'
  ],
  appointment: ['appointment appointments meeting meetings cita citas rendezvous'],
  pay: [
    'pay pays paying paid payment',
    'paye paie payez payer payé payée paiement régler réglé règlement',
    'pagar pague paga pagará pagado pago abonar'
  ]
})) {
  for (const word of forms.join(' ').split(' ')) actions.set(word, family);
}

function actionSequence(text) {
  const words = text.replace(/rendez[- ]vous/gu,'rendezvous').match(/[\p{L}\p{M}]+/gu) || [];
  return words.map(word=>actions.get(word)).filter(Boolean);
}

// Call with normalized text stripped of numbers, addresses and links.
export function changesActions(source, output) {
  const before = actionSequence(source);
  const after = actionSequence(output);
  // A rewrite must not insert a new transaction into an unrelated message.
  if (!before.length) return after.some(action=>['pay','cancel','sign','confirm'].includes(action));
  // A payment may be the object of a receipt in either active or passive voice.
  if (before.length===2 && after.length===2 &&
      [before,after].every(list=>list.includes('receive') && list.includes('pay'))) return false;
  return before.join(',') !== after.join(',');
}

// Replies may add greetings and turn an instruction into a sentence. Compare
// only explicit decisions, without treating every instruction verb as draft text.
const decisions=new Map();
for(const [kind,words] of Object.entries({
  accept:'accept accepts accepted accepting acceptance approve approves approved approval agree agreed accepter accepte acceptez acceptons accepté acceptée acceptation approuver approuve approuvons approuvé accepterai aceptar acepto acepta aceptamos aceptado aceptada apruebo aprobar aprobado',
  decline:'decline declines declined declining reject rejects rejected rejection refuse refuses refused refusal refuser refus refusons refusez refusé refusée décliner décline déclinons rejeter rejette rejet rejetons rechazar rechazo rechaza rechazamos rechazado rechazada declinar declino declinamos',
  hold:'hold holding suspend suspends suspending pause pausing suspendre suspende suspendez suspendons suspension bloquer bloque bloquez geler gèle gelez suspender suspenda suspendan suspenderlo retener retenga aplazar aplace pausar',
  held:'held suspended paused suspendu suspendue bloqué bloquée gelé gelée suspendido suspendida retenido retenida aplazado aplazada pausado pausada',
  release:'release released resume resumed débloquer débloque débloquez débloqué reprendre reprenez reanudar reanude liberar libere liberado'
})) {
  for(const word of words.split(' '))decisions.set(word,kind);
}

function decisionSequence(text) {
  const hasPayment=actionSequence(text).includes('pay');
  const words=text.match(/[\p{L}\p{M}]+/gu) || [];
  const sequence=[];
  for(const word of words){
    const kind=decisions.get(word);
    if(!kind || (kind!=='accept' && kind!=='decline' && !hasPayment))continue;
    if(sequence.at(-1)!==kind)sequence.push(kind);
  }
  return sequence.join(',');
}

// A direct decision must be the sender's own, unconditional act. Reporting
// the recipient's choice or asking them to decide changes the instruction.
const acceptRequest=/^(?:(?:please|politely|formally|por favor,?|veuillez) )?(?:accept|accepter|aceptar)(?!\p{L})/u;
const declineRequest=/^(?:(?:please|politely|respectfully|por favor,?|veuillez) )?(?:decline|reject|refuse|refuser|décliner|rejeter|rechazar|declinar)(?!\p{L})/u;
const senderAccept=/(?<!\p{L})(?:j'accepte|nous acceptons|(?:i|we) (?:hereby )?accept|acepto|aceptamos)(?!\p{L})/u;
const senderDecline=/(?<!\p{L})(?:je (?:refuse|décline|rejette)|nous (?:refusons|déclinons|rejetons)|(?:i|we) (?:(?:politely|respectfully|hereby) )?(?:decline|reject|refuse)|rechazo|rechazamos|declino|declinamos)(?!\p{L})/u;
const conditional=/(?<!\p{L})(?:si|if|unless|provided that|on condition that|à condition|sous réserve|a condición|siempre que)(?!\p{L})/u;
const reversedRefusal=/(?<!\p{L})(?:refus(?:e|ons) de|(?:decline|refuse) to|me niego a|nos negamos a) (?:refuser|rejeter|décliner|decline|reject|refuse|rechazar|declinar)(?!\p{L})/u;

// A decision concerns a particular object. Mentioning it in a greeting
// cannot compensate for accepting something else in the next sentence.
const decisionObjects = [
  /^(?:devis|quotes?|quotations?|estimates?|presupuestos?)$/u,
  /^(?:factures?|invoices?|bills?|facturas?)$/u,
  /^(?:contrats?|contracts?|contratos?)$/u,
  /^(?:invitations?|invitación|invitaciones)$/u,
  /^(?:remboursements?|refunds?|reembolsos?)$/u,
  /^(?:livraisons?|delivery|deliveries|entregas?)$/u,
  /^(?:paiements?|payments?|pagos?)$/u,
  /^(?:annulations?|cancel|cancell?ations?|annuler|cancelar|cancelación|cancelaciones)$/u,
  /^(?:changements?|modifications?|modifier|changes?|amendments?|changing|cambios?|cambiar|modificación|modificaciones)$/u
];

function changesDecisionObject(source,output,sender) {
  const subject=text=>text.slice(text.match(sender)?.index ?? 0).split(/[.!?;]/u,1)[0];
  const before=subject(source), after=subject(output);
  const scope=/(?<!\p{L})(?:accept that|accepter? que|acceptons que|aceptar que|acepto que|aceptamos que)(?!\p{L})/u;
  if(scope.test(before)!==scope.test(after))return true;
  if(/^rechazo (?:cortés|educado|formal) (?:al|del|de|a) /u.test(after))return true;
  const followUp=/(?:would appreciate clarification|clarify the next steps|préciser les prochaines étapes|aclarar los próximos pasos)/u;
  if(!followUp.test(source) && followUp.test(output))return true;
  const words=text=>text.match(/[\p{L}\p{M}]+/gu) || [];
  const original=words(before), proposed=words(after);
  return decisionObjects.some(pattern=>original.some(w=>pattern.test(w))!==proposed.some(w=>pattern.test(w)));
}

function changesDecisionMaker(source,output) {
  const request=source.trim();
  // A courtesy phrase may already be addressed to the recipient.
  if (/^(?:please accept (?:my|our) |veuillez accepter (?:mes|nos) |por favor,? acepte )/u.test(request)) {
    return senderAccept.test(output) && !senderAccept.test(request);
  }
  const sender=acceptRequest.test(request) || senderAccept.test(request) ? senderAccept :
    declineRequest.test(request) || senderDecline.test(request) ? senderDecline : null;
  if (!sender) return false;
  return !sender.test(output) || reversedRefusal.test(output) ||
    changesDecisionObject(request,output,sender) ||
    conditional.test(request)!==conditional.test(output);
}

export function changesDecision(source,output) {
  const before=decisionSequence(source);
  if(before!==decisionSequence(output))return true;
  if (changesDecisionMaker(source,output)) return true;
  if(!before)return false;
  // Do not turn a decision into an unsolicited question or invite negotiation.
  const asks=/(?<!\p{L})(?:ask|asking|demander|demande|pregunta|preguntar|pedir|pide)(?!\p{L})/u;
  if(output.includes('?') && !source.includes('?') && !asks.test(source))return true;
  const alreadyAsked=/(?<!\p{L})(?:asked|ai demandé|avons demandé|he pedido|he solicitado|pedí|solicité)(?!\p{L})/u;
  if(asks.test(source) && !alreadyAsked.test(source) && alreadyAsked.test(output))return true;
  const inability=/(?<!\p{L})(?:unable|impossible|incapable|imposible|incapaz|impossibilité)(?!\p{L})/u;
  if(inability.test(source)!==inability.test(output))return true;
  // "Please put it on hold" is not evidence that the payment was stopped.
  const completed=/(?:\b(?:have|has|already|we've|i've) (?:already )?(?:put|placed)\b.{0,80}\bon hold\b|\b(?:is|was|now) (?:now )?on hold\b)/u;
  return before.split(',').includes('hold') && completed.test(source)!==completed.test(output);
}

// A request to another person does not authorize a first-person promise.
// Compare each family separately so availability cannot authorize a payment.
const promises = [
  /(?<!\p{L})(?:je (?:suis|serai) (?:bien )?(?:disponible|libre|présente?)|nous (?:sommes|serons) (?:disponibles|libres|présent(?:e)?s)|i(?: am|'m| will be|'ll be) (?:available|free|there)|we(?: are|'re| will be|'ll be) (?:available|free|there)|(?:i|we) can make it|(?:estoy|estaré) (?:disponible|libre)|(?:estamos|estaremos) (?:disponibles|libres)|puedo asistir|podemos asistir)(?!\p{L})/u,
  /(?<!\p{L})(?:(?:je|nous) (?:(?:vous|te|lui|leur) )?(?:enverrai|enverrons|transmettrai|transmettrons)|(?:i|we)(?: will|'ll) (?:send|forward)|enviaré|enviaremos|remitiré|remitiremos)(?!\p{L})/u,
  /(?<!\p{L})(?:(?:je|nous) (?:(?:vous|te|lui|leur) )?(?:paierai|payerai|paierons|payerons|réglerai|réglerons)|(?:i|we)(?: will|'ll) pay|pagaré|pagaremos|abonaré|abonaremos)(?!\p{L})/u,
  /(?<!\p{L})(?:je signerai|nous signerons|(?:i|we)(?: will|'ll) sign|firmaré|firmaremos)(?!\p{L})/u
];

export function addsPromise(source,output) {
  return promises.some(pattern=>pattern.test(output) && !pattern.test(source));
}

// A copied instruction is not an email. Keep direct draft text eligible.
export function missesReplyRequest(source,output) {
  const clean=text=>text.trim().replace(/[.!?…]+$/u,'').trimEnd();
  const directive=/^(?:demander|refuser|accepter|remercier|dire|ask|accept|decline|thank|tell|pedir|preguntar|pregunta|rechazar|aceptar|agradecer|decir) /u;
  if (directive.test(source.trim()) && clean(source)===clean(output)) return true;
  // A requested message must not turn into coaching for its author.
  const advice=/(?<!\p{L})(?:je (?:vous |te )?(?:suggère|conseille|recommande)|vous (?:devriez|pourriez) demander|i (?:would )?(?:recommend|suggest|advise)|you (?:should|could) ask|(?:te |le )?(?:recomiendo|recomendaría|aconsejo|sugiero)|deberías pedir)(?!\p{L})/u;
  if (/^(?:demander|ask|pedir|pregunta|preguntar) /u.test(source.trim()) &&
      !advice.test(source) && advice.test(output)) return true;
  const delayed=/(?<!\p{L})(?:je demanderai|nous demanderons|(?:i|we)(?: will|'ll) ask|pediré|pediremos|preguntaré|preguntaremos)(?!\p{L})/u;
  if (/^(?:demander|ask|pedir|pregunta|preguntar) /u.test(source.trim()) &&
      !delayed.test(source) && delayed.test(output)) return true;
  const asksWhether=/^(?:demander si|ask (?:if|whether)|(?:pregunta|preguntar) si) /u;
  if (!asksWhether.test(source.trim()) || output.includes('?')) return false;
  // Indirect questions can end with a period.
  return !/(?<!\p{L})(?:savoir si|dire si|confirmer si|wondering (?:if|whether)|let me know (?:if|whether)|confirm (?:if|whether)|saber si|confirmar si|indicar si)(?!\p{L})/u.test(output);
}
