import translations from './translations.json' with {type:'json'};
const supported=['fr','en','es'];
const preferred=typeof window==='undefined'?'fr':localStorage.getItem('mail-language') || navigator.language.split('-')[0];
export const language=supported.includes(preferred)?preferred:'fr';
if(typeof document!=='undefined') document.documentElement.lang=language;
export function tr(key,...values){
  const pair=Object.hasOwn(translations,key)?translations[key]:null;
  const text=language==='fr'||!pair?key:pair[language==='en'?0:1];
  let i=0;
  return values.length ? text.replace(/\{\}/g,()=>String(values[i++])) : text;
}
export function changeLanguage(lang){
  if(!supported.includes(lang) || lang===language) return;
  localStorage.setItem('mail-language',lang);
  location.reload();
}
