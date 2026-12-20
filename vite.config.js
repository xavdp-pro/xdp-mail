import {plans} from './src/payment.mjs';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import {unlinkSync} from 'node:fs';

// Only named store modes can produce store assets. Gradle checks the marker again.
export default defineConfig(({mode,command})=>{
  const channel=['fdroid','play'].includes(mode)?mode:'direct';
  if(channel==='direct')plans({...loadEnv(mode,process.cwd(),'VITE_DODO_AI_'),DEV:command==='serve'});
  return {
    base:'./',
    define:{__MAIL_CHANNEL__:JSON.stringify(channel)},
    plugins:[react(),tailwindcss(),{
      name:'mail-distribution',
      apply:'build',
      enforce:'pre',
      transform(code,id){
        if(channel==='direct' || !id.endsWith('/src/translations.json'))return;
        const texts=JSON.parse(code);
        for(const key of Object.keys(texts)){
          if(/Dodo Payments|14,99 €|Abonnement annuel|Achat unique|Tarifs envisagés/.test(key) ||
            (channel==='fdroid' && /Liquid AI|LFM2\.5/.test(key)))delete texts[key];
        }
        return {code:JSON.stringify(texts),map:null};
      },
      generateBundle(){this.emitFile({type:'asset',fileName:'mail-channel.txt',source:channel});},
      writeBundle({dir}){
        if(channel==='fdroid')unlinkSync(dir+'/liquid-license.txt');
      }
    }],
    build:{outDir:'dist',emptyOutDir:true,sourcemap:false},
  };
});
