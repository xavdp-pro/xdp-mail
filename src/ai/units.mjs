// The numeric sequence alone cannot distinguish 9 am from 9 pm or days from months.
// Keep units in source order. Accept common local spelling and plural variants.
const groups=[
  'janvier janv january jan enero','fevrier fevr february feb febrero',
  'mars march mar marzo','avril avr april apr abril','mai may mayo',
  'juin june jun junio','juillet juil juill july jul julio','aout august aug agosto',
  'septembre september septiembre sept sep','octobre october octubre oct',
  'novembre november noviembre nov','decembre december diciembre dec',
  'minute minutes minuto minutos min mins','heure heures hour hours hora horas hr hrs',
  'jour jours day days dia dias','semaine semaines week weeks semana semanas',
  'mois month months mes meses','an ans annee annees year years año años',
  'matin morning','midi noon mediodia','soir evening noche','afternoon tarde','minuit midnight medianoche',
  'euro euros','dollar dollars dolar dolares','pound pounds livre livres libra libras',
  'cent cents hundred hundreds cien cientos','mille thousand thousands mil',
  'million millions millon millones','milliard milliards billion billions','billon billones',
  'utc','gmt','cet','cest','pst','pdt','est','edt'
];
const units=new Map(groups.flatMap((group,id)=>group.split(' ').map(word=>[word,id])));
function sequence(input) {
  const text=input.normalize('NFC')
    .replace(/https?:\/\/[^\s<>"']+|www\.[^\s<>"']+|[\w.+-]+@[\w.-]+\.[a-z]+/giu,' ')
    .replace(/(\d)\s*([ap])\.?\s*m\b\.?/giu,(_,n,p)=>n+' meridiem'+p.toLowerCase()+' ');
  const result=[];
  for(const {0:word,index} of text.matchAll(/[\p{L}\p{M}]+/gu)){
    if(word==='meridiema'||word==='meridiemp'){result.push(word);continue;}
    const key=word.toLowerCase().replace(/[áàâ]/g,'a').replace(/[éèê]/g,'e').replace(/[íî]/g,'i').replace(/[óô]/g,'o').replace(/[úû]/g,'u');
    // "an" is also an English article and "mes" is a French possessive.
    if(key==='an' && !/(?:\d|\bun|\bl['’])\s*$/iu.test(text.slice(0,index)))continue;
    if(key==='mes' && !/(?:\d|\b(?:un|el|este|cada|proximo|próximo|del))\s+$/iu.test(text.slice(0,index)))continue;
    // Common French words "cet" and "est" are not timezone designators.
    if((key==='cet'||key==='est') && word!==word.toUpperCase())continue;
    if(units.has(key))result.push(units.get(key));
  }
  return result;
}
export function changesUnits(source,proposal){
  return JSON.stringify(sequence(source))!==JSON.stringify(sequence(proposal));
}
