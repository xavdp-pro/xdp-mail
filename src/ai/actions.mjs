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
