import {tr} from '../locale.js';
import React from 'react';
import { ExternalLink, CreditCard } from 'lucide-react';
import { plans } from '../payment.mjs';

export default function XdpPayment(){
  const offers = plans(import.meta.env).filter(offer=>offer.url);
  if (!offers.length) return null;
  return <section className="rounded-xl border border-slate-200 p-4 space-y-3">
    <strong className="flex items-center gap-2 text-sm text-slate-900"><CreditCard size={18}/>{tr("Paiement")}</strong>
    <p>XDP Mail Pro · {offers.some(o=>o.url) ? tr("Paiement sur Dodo Payments") : tr("Tarifs envisagés · ventes non ouvertes")}</p>
    {offers.map(({label, price, url})=><div key={label} className="rounded-lg bg-slate-50 p-3">
      <div className="flex flex-wrap justify-between gap-2"><span>{label}</span><b>{price}</b></div>
      {url && <a className="flex items-center justify-center gap-2 rounded-lg bg-slate-900 text-white font-bold py-3 mt-2" href={url} rel="noreferrer">{tr("Payer avec Dodo Payments")} <ExternalLink size={16}/></a>}
    </div>)}
    {!offers.some(o=>o.url) && <p>{tr("Dodo Payments sera disponible à l’ouverture des ventes.")}</p>}
    <a className="block underline" href="mailto:xavier@xavdp.pro">{tr("Contacter l’éditeur")}</a>
  </section>;
}
