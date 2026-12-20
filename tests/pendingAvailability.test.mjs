import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';

// Exercise actual model selection and review with an isolated Android bridge.
test('a complete French availability request stays tentative and never bypasses model checks',async t=>{
  const id='lfm2.5-1.2b';
  const info={downloaded:true,blockedReason:''};
  const status={models:{[id]:info}};
  let calls=0;
  globalThis.testAvailabilityBridge={
    getModelStatus:async()=>status,
    generate:async()=>{calls++;return {text:'Je suis disponible jeudi à 14h30.'};},
  };
  t.after(()=>{delete globalThis.testAvailabilityBridge;});
  const bundle=await build({
    entryPoints:[fileURLToPath(new URL('../src/ai/localAi.js',import.meta.url))],
    bundle:true,format:'esm',write:false,plugins:[{name:'mock-android',setup(b){
      b.onResolve({filter:/^@capacitor\/core$/},()=>({path:'bridge',namespace:'mock'}));
      b.onLoad({filter:/.*/,namespace:'mock'},()=>({contents:
        'export const Capacitor={isNativePlatform:()=>true}; export const registerPlugin=()=>globalThis.testAvailabilityBridge;'}));
    }}],
  });
  const {draftReply}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
  const settings={enabled:true,modelId:id};
  const request='Demander à Camille si jeudi à 14h30 convient. Ma disponibilité reste à confirmer.';
  assert.equal(await draftReply(request,settings),'Bonjour Camille,\n\nEst-ce que jeudi à 14h30 vous convient ?\nMa disponibilité reste à confirmer.');
  assert.equal(await draftReply('Demander à Émilie-Rose si lundi à 9:05 convient. Ma disponibilité est à confirmer.',settings),
    'Bonjour Émilie-Rose,\n\nEst-ce que lundi à 9:05 vous convient ?\nMa disponibilité est à confirmer.');
  info.blockedReason='RAM';
  await assert.rejects(draftReply(request,settings),/indisponible/);
  info.blockedReason='';
  await assert.rejects(draftReply(request,{...settings,enabled:false}),/indisponible/);
  assert.equal(calls,0);
  for(const other of [request+' Sinon, annuler.',request.replace('14h30','25h90'),request.replace('convient','ne convient pas'),request.replace('Camille','Camille et Léa')]){
    await assert.rejects(draftReply(other,settings));
  }
  assert.equal(calls,4);
});
