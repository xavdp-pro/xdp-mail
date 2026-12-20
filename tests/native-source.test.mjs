import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,writeFileSync,existsSync,mkdirSync,copyFileSync,symlinkSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

test('offline native builds reject absent and damaged source archives before compilation',t=>{
  const dir=mkdtempSync(join(tmpdir(),'mail-source-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  writeFileSync(join(dir,'curl'),'#!/bin/sh\ntouch "$MAIL_BUILD_DIR/network-attempt"\nexit 12\n',{mode:0o755});
  const env={...process.env,PATH:dir+':'+process.env.PATH,MAIL_BUILD_OFFLINE:'1',MAIL_BUILD_DIR:dir};
  const run=()=>spawnSync('bash',['native/build.sh'],{env,encoding:'utf8'});
  const absent=run();
  assert.equal(absent.status,1);
  assert.match(absent.stderr,/Missing llama.cpp source archive/);
  writeFileSync(join(dir,'llama.tar.gz'),'invalid');
  assert.equal(run().status,1);
  assert.equal(existsSync(join(dir,'network-attempt')),false);
  assert.equal(existsSync(join(dir,'llama.cpp-b13540')),false);
});

test('F-Droid verifies its extracted source tree without downloading replacements',t=>{
  const dir=mkdtempSync(join(tmpdir(),'mail-source-tree-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const native=join(dir,'native');
  const tree=join(native,'llama.cpp-b13540');
  mkdirSync(native);
  for(const name of ['build.sh','fdroid-source.sh']){
    copyFileSync(join('native',name),join(native,name));
  }
  const run=()=>spawnSync('bash',['native/build.sh','fdroid'],{
    cwd:dir,encoding:'utf8',env:{...process.env,MAIL_BUILD_OFFLINE:'1',MAIL_BUILD_DIR:dir}
  });
  const missing=run();
  assert.equal(missing.status,1);
  assert.match(missing.stderr,/Missing F-Droid native source tree/);
  mkdirSync(tree);
  writeFileSync(join(tree,'CMakeLists.txt'),'changed');
  const modified=run();
  assert.equal(modified.status,1);
  assert.match(modified.stderr,/Unexpected F-Droid native sources/);
  symlinkSync('CMakeLists.txt',join(tree,'alias'));
  const linked=run();
  assert.equal(linked.status,1);
  assert.match(linked.stderr,/Unexpected native source file type/);
  assert.equal(existsSync(join(dir,'arm-fdroid')),false);
});
