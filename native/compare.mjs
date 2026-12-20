import {spawnSync} from 'node:child_process';
import {buildIsolatedPrompt} from '../src/ai/promptShield.js';
const dir=process.env.MAIL_BUILD_DIR;
const message={subject:'Réunion',from_name:'Camille', text:'Bonjour, notre réunion est déplacée à jeudi à 14h30. Merci de confirmer avant mercredi. Camille'};
const systemPrompt='Réponds toujours en français, de manière concise, claire et professionnelle.';
const cases=[
 buildIsolatedPrompt({systemPrompt,message,task:'Résume le message en français. Préserve les dates et les horaires.'}),
 buildIsolatedPrompt({systemPrompt,message,task:'Rédige un bref brouillon en français. Demande si la réunion peut se faire en vidéo. Ne confirme pas la présence.'}),
 {system:systemPrompt,user:'Corrige les fautes. Réponds uniquement par le texte corrigé.\nBonjour, je vous envoi les document demander. Merci.'}
];
for(const file of process.argv.slice(2)){
 for(const {system,user} of cases){
  const res=spawnSync(dir+'/smoke',[file],{input:system+'\0'+user,encoding:'utf8'});
  if(res.status!==0) throw new Error(res.stderr.slice(-500));
  console.log(file,res.stdout);
 }
}
