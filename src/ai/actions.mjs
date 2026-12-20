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

export function changesDecision(source,output) {
  const before=decisionSequence(source);
  if(before!==decisionSequence(output))return true;
  // A direct acceptance instruction must become the sender's own decision.
  if (/^(?:accepter|accept|aceptar) /u.test(source.trim()) &&
      !/(?<!\p{L})(?:j'accepte|nous acceptons|(?:i|we) (?:hereby )?accept|acepto|aceptamos)(?!\p{L})/u.test(output)) return true;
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
  const asksWhether=/^(?:demander si|ask (?:if|whether)|(?:pregunta|preguntar) si) /u;
  if (!asksWhether.test(source.trim()) || output.includes('?')) return false;
  // Indirect questions can end with a period.
  return !/(?<!\p{L})(?:savoir si|dire si|confirmer si|wondering (?:if|whether)|let me know (?:if|whether)|confirm (?:if|whether)|saber si|confirmar si|indicar si)(?!\p{L})/u.test(output);
}
