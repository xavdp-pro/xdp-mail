// Extract source spans without guessing a locale, currency conversion or date order.
const space = String.raw`[ \t\u00a0\u202f]`;
const currency = String.raw`(?:€|\$|£|EUR|USD|GBP|euros?)`;
const amount = String.raw`(?:\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d{1,3}(?:${space}\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)`;
const sign = String.raw`[+−-]${space}*`;
const prefix = String.raw`(?:${sign}${currency}${space}*|${currency}${space}*(?:${sign})?)${amount}(?!${space}+\d)`;
const suffix = String.raw`(?<!\d${space})(?:${sign})?${amount}${space}*${currency}`;
// Never restart inside a decimal, an identifier or an invalid group of digits.
const money = new RegExp(String.raw`(?<![\p{L}\p{N}_.,+−-])(?:${prefix}|${suffix})(?![\p{L}\p{N}_]|[.,]\d)`,'giu');

const day = String.raw`(?:0?[1-9]|[12]\d|3[01])`;
const month = String.raw`(?:0?[1-9]|1[0-2])`;
const months = [
  'janv(?:ier)?|f[ée]vr(?:ier)?|mars|avr(?:il)?|mai|juin|juill?(?:et)?|ao[ûu]t|sept(?:embre)?|oct(?:obre)?|nov(?:embre)?|d[ée]c(?:embre)?',
  'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?',
  'enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre',
];
const dates = [
  String.raw`\d{4}-${month}-${day}`,
  String.raw`(?:${day}/${month}|${month}/${day})/(?:\d{4}|\d{2})`,
  String.raw`${day}(?:st|nd|rd|th)? +(?:de +)?(?:${months.join('|')})(?: +(?:de +)?\d{4})?`,
  String.raw`(?:${months[1]}) +${day}(?:st|nd|rd|th)?(?:,? +\d{4})?`,
  'demain|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche',
  'tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday',
  'mañana|lunes|martes|mi[ée]rcoles|jueves|viernes|s[áa]bado|domingo',
];
const calendar=new RegExp(String.raw`(?<![\p{L}\p{N}_])(?:${dates.join('|')})(?![\p{L}\p{N}_])`,'giu');

function distinct(pattern,text) {
  const values=new Map();
  for(const [span] of text.matchAll(pattern)){
    const key=span.toLowerCase();
    if(!values.has(key))values.set(key,span);
    if(values.size===4)break;
  }
  return [...values.values()];
}

export function mailFacts(text){
  return {dates:distinct(calendar,text),amounts:distinct(money,text)};
}
