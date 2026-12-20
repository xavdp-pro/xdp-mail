import {execFileSync} from 'node:child_process';
import {readFileSync,mkdtempSync,writeFileSync,unlinkSync,rmdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';

const [channel,file]=process.argv.slice(2);
assert.ok(['fdroid','play'].includes(channel) && file,'Usage: node scripts/check-store.mjs fdroid|play artifact');
const path=resolve(file);
const tools=join(process.env.ANDROID_HOME,'build-tools',process.env.BUILD_TOOLS_VERSION||'35.0.0');
const run=(cmd,...args)=>execFileSync(cmd,args,{maxBuffer:48*1024*1024});
const entries=run('unzip','-Z1',path).toString().trim().split('\n');
const asset=name=>run('unzip','-p',path,name);
const play=channel==='play';
const gradle=readFileSync('android/app/build.gradle','utf8');
const code=gradle.match(/versionCode\s+(\d+)/)?.[1];
const version=JSON.parse(readFileSync('package.json','utf8')).version;
assert.ok(Number(code)>7 && version!=='1.1.0','Do not reuse the direct release version');
assert.equal(gradle.match(/versionName\s+"([^"]+)"/)?.[1],version);
for(const locale of ['en-US','fr-FR','es-ES']){
  const notes=readFileSync('fastlane/metadata/android/'+locale+'/changelogs/'+code+'.txt','utf8').trim();
  assert.ok(notes.length>0 && notes.length<=500,locale+' changelog');
}
const base=play?'base/':'';
const web=base+'assets/public/';
assert.equal(asset(web+'mail-channel.txt').toString(),channel);
assert.ok(!entries.some(p=>/\.(gguf|onnx|jks|keystore)$/i.test(p)));
assert.ok(!entries.some(p=>/^META-INF\/[^/]+\.(RSA|SF|EC|DSA)$/i.test(p)));
const js=asset(web+'assets/*.js').toString();
assert.ok(!/dodopayments|Dodo Payments|pdt_canary|14,99 €|39,99 €/i.test(js),'Unexpected payment content in store assets');
assert.equal(entries.includes(web+'liquid-license.txt'),play);
assert.equal(/Liquid AI|LFM2\.5|liquid-license/.test(js),play);
const dex=asset(base+(play?'dex/':'')+'classes*.dex').toString('latin1');
assert.equal(dex.includes('huggingface.co/LiquidAI/'),play);
for(const language of ['fr','en','es'])assert.ok(dex.includes('proofbird/gector-bert-'+language));
for(const size of ['0.5B','1.5B'])assert.ok(dex.includes('Qwen/Qwen2.5-'+size));
if(play){
  const bundle=(cmd,...args)=>run(process.env.BUNDLETOOL||'bundletool',cmd,...args,'--bundle='+path).toString();
  bundle('validate');
  const manifest=bundle('dump','manifest','--module=base');
  assert.ok(manifest.includes('android:versionCode="'+code+'"'));
  assert.ok(manifest.includes('android:versionName="'+version+'"'));
  assert.match(manifest,/package="pro\.xavdp\.mail"/);
  assert.match(manifest,/android:targetSdkVersion="36"/);
  assert.match(bundle('dump','config'),/PAGE_ALIGNMENT_16K/);
}else{
  const badging=run(join(tools,'aapt'),'dump','badging',path).toString();
  assert.ok(badging.includes("versionCode='"+code+"' versionName='"+version+"'"));
  assert.match(badging,/package: name='pro\.xavdp\.mail'/);
  assert.match(badging,/targetSdkVersion:'36'/);
  run(join(tools,'zipalign'),'-c','-P','16','4',path);
  const signing=run('unzip','-tq',path);
  assert.match(signing.toString(),/No errors detected/);
  assert.ok(!readFileSync(path).includes(Buffer.from('APK Sig Block 42')),'Unexpected APK signing block');
}
const libs=entries.filter(name=>/^(base\/)?lib\/(arm64-v8a|x86_64)\/[^/]+\.so$/.test(name));
for(const abi of ['arm64-v8a','x86_64']){
  for(const name of ['libmailai','libonnxruntime','libonnxruntime4j_jni']){
    assert.ok(libs.includes(base+'lib/'+abi+'/'+name+'.so'));
  }
}
const directory=mkdtempSync(join(tmpdir(),'mail-elf-'));
const elf=join(directory,'check.so');
try{
  for(const lib of libs){
    writeFileSync(elf,asset(lib));
    const segments=run('readelf','-lW',elf).toString().split('\n').filter(line=>/^\s*LOAD\s/.test(line));
    assert.ok(segments.length && segments.every(line=>Number(line.trim().split(/\s+/).at(-1))>=16384),lib);
  }
}finally{
  try{unlinkSync(elf);}catch(e){if(e.code!=='ENOENT')throw e;}
  rmdirSync(directory);
}
console.log(channel,'verified package, target SDK, catalogue, checkout exclusion and 16 KiB alignment for',libs.length,'64-bit libraries');
