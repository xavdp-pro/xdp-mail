import test from 'node:test';
import assert from 'node:assert/strict';
import { readSize, readingSize, saveSize, sizes } from '../src/textSize.js';

test('medium is the default even when storage is denied or malformed', () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  try {
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('denied'); } });
    assert.equal(readSize(), 'medium');
    assert.doesNotThrow(() => saveSize('large'));
    for (const bad of [null, undefined, 'constructor', '22px', {}, ['large']]) {
      assert.equal(readingSize(bad), 18);
    }
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor);
    else delete globalThis.localStorage;
  }
});

test('each text size survives a reload independently of the language', () => {
  const data = new Map([['mail-language','es']]);
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  try {
    Object.defineProperty(globalThis, 'localStorage', {configurable:true, value:{
      getItem: key => data.get(key), setItem: (key, value) => data.set(key, value),
    }});
    assert.equal(readSize(), 'medium');
    assert.deepEqual(sizes.map(readingSize), [15,18,21]);
    for (const size of sizes) {
      saveSize(size);
      assert.equal(readSize(), size);
      assert.equal(data.get('mail-language'), 'es');
    }
    saveSize('invalid');
    assert.equal(readSize(), 'medium');
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor);
    else delete globalThis.localStorage;
  }
});
