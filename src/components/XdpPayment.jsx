import React from 'react';
import {CreditCard,ExternalLink} from 'lucide-react';
import {tr} from '../locale.js';
import {configuredOffers} from '../payment.mjs';

export default function XdpPayment(){
  const [offer]=configuredOffers();
  if(!offer)return null;
  return <section className="space-y-3 rounded-xl border border-slate-200 p-4 text-sm">
    <strong className="flex items-center gap-2"><CreditCard size={18}/> XDP Mail AI</strong>
    <p>{offer.description}</p>
    <div className="flex flex-wrap justify-between gap-2"><span>{offer.label}</span><b>{offer.price}</b></div>
    <a className="flex items-center justify-center gap-2 rounded-lg bg-slate-900 py-3 font-bold text-white"
      href={offer.url} target="_blank" rel="noopener noreferrer">{tr("Payer avec Dodo Payments")} <ExternalLink size={16}/></a>
    <a className="block underline" href="mailto:xavier@xavdp.pro">{tr("Contacter l’éditeur")}</a>
  </section>;
}
