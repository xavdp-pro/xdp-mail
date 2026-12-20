import {language,tr} from './locale.js';

// The only accepted input is a product link. Never propagate customer parameters.
export function checkoutUrl(value,{development=false}={}) {
  if(value==null || value==='')return null;
  const product=typeof value==='string' && /^https:\/\/(test\.)?checkout\.dodopayments\.com\/buy\/(pdt_[a-zA-Z0-9_-]+)\/?(?:\?quantity=1)?$/.exec(value);
  if(!product || Boolean(product[1])!==development)throw new Error('Dodo product URL does not match the build environment');
  const url=new URL(value);
  url.search=new URLSearchParams({
    quantity:'1',singlePage:'true',redirect_url:'https://mail.xavdp.pro/payment-return'
  }).toString();
  return url.href;
}

const descriptions={
  fr:'APK Android signé et code source GPL livrés par e-mail après paiement. Correction locale en français, anglais et espagnol. Téléchargement séparé des modèles. Vérifiez la compatibilité avant achat.',
  en:'Signed Android APK and GPL source delivered by email after payment. On-device proofreading in English, French and Spanish. Download models separately. Check compatibility before purchase.',
  es:'APK de Android firmado y código fuente GPL por correo tras el pago. Corrección local en español, francés e inglés. Los modelos se descargan por separado. Comprueba la compatibilidad antes de comprar.'
};

export function plans(env={}) {
  if(env.VITE_DODO_AI_ENABLED!=='true')return [];
  const cents=env.VITE_DODO_AI_EUR_CENTS;
  const url=checkoutUrl(env.VITE_DODO_AI_LINK,{development:env.DEV===true});
  if(!url || typeof cents!=='string' || !/^[1-9]\d{0,6}$/.test(cents))throw new Error('An enabled AI offer requires a product and a price in EUR cents');
  const price=new Intl.NumberFormat(language,{style:'currency',currency:'EUR'}).format(Number(cents)/100);
  return [{label:tr('Achat unique'),price,url,description:descriptions[language]}];
}

// Enumerate public settings explicitly so unrelated build settings stay out of the bundle.
export function configuredOffers(){
  if(import.meta.env.VITE_DODO_AI_ENABLED!=='true')return [];
  return plans({
    DEV:import.meta.env.DEV,
    VITE_DODO_AI_ENABLED:'true',
    VITE_DODO_AI_LINK:import.meta.env.VITE_DODO_AI_LINK,
    VITE_DODO_AI_EUR_CENTS:import.meta.env.VITE_DODO_AI_EUR_CENTS
  });
}
