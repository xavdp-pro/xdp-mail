import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,writeFileSync,existsSync} from 'node:fs';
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
