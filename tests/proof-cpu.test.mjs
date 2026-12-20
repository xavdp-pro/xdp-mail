import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,unlink,rmdir} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {proofWorker} from '../native/proof-cpu.mjs';

test('reject incomplete Linux proofreading installations before inference',async()=>{
  const models=await mkdtemp(join(tmpdir(),'cpu-model-test-'));
  const binary=process.execPath;
  try {
    await assert.rejects(proofWorker({models,binary:'relative'}),/configuration/);
    await assert.rejects(proofWorker({models,binary}),{code:'ENOENT'});
    await writeFile(join(models,'fr.onnx'),'synthetic incomplete download');
    await assert.rejects(proofWorker({models,binary}),/checksum/);
  }finally{
    await unlink(join(models,'fr.onnx')).catch(()=>{});
    await rmdir(models);
  }
});
