import {tr} from './locale.js';
// Public Dodo checkout link only. Never include a merchant API key in either client.
export function checkoutUrl(value) {
  if (!value) return null;
  const u = new URL(value);
  if (!['https://checkout.dodopayments.com','https://test.checkout.dodopayments.com'].includes(u.origin)
      || u.username || u.password || !/^\/buy\/pdt_[a-zA-Z0-9_-]+\/?$/.test(u.pathname))
    throw new Error('Expected a Dodo Payments product link');
  if (u.origin.includes('test.') && !import.meta.env?.DEV) throw new Error('Test link in release');
  return u.href;
}

export function plans(env = {}) {
  const links = [env.VITE_DODO_ANNUAL, env.VITE_DODO_LIFETIME].map(checkoutUrl);
  if (links[0] && links[1] && new URL(links[0]).pathname.replace(/\/$/,'') === new URL(links[1]).pathname.replace(/\/$/,'')) throw new Error('Use two separate Dodo products');
  return [
    {label:tr("Abonnement annuel"), price:tr("14,99 € / an"), url:links[0]},
    {label:tr("Achat unique"), price:'39,99 €', url:links[1]},
  ];
}
