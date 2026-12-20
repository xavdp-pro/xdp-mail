import test from 'node:test';
import assert from 'node:assert/strict';
import messages from '../src/translations.json' with {type:'json'};

test('English and Spanish preserve all French interpolation slots', () => {
  const count = text => text.split('{}').length - 1;
  for (const [source, translations] of Object.entries(messages)) {
    assert.equal(translations.length, 2, source);
    for (const translated of translations) {
      assert.ok(translated.trim(), source);
      assert.equal(count(translated), count(source), source);
    }
  }
});

test('device language, explicit preference and fallback select the right interface', async t => {
  const stored = new Map();
  function setGlobal(key, value) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{configurable:true,value});
    t.after(()=>{
      if (descriptor) Object.defineProperty(globalThis,key,descriptor);
      else delete globalThis[key];
    });
  }
  setGlobal('window', {});
  setGlobal('localStorage', {
    getItem: key => stored.get(key),
    setItem: (key, value) => stored.set(key, value),
  });
  const reload = t.mock.fn();
  setGlobal('location', {reload});
  setGlobal('navigator', {language:'en-GB'});
  const en = await import('../src/locale.js?default');
  assert.equal(en.language, 'en');
  assert.equal(en.tr('Ouvrir {}','XDP Mail'), 'Open XDP Mail');
  en.changeLanguage('xx');
  assert.equal(reload.mock.callCount(), 0);
  en.changeLanguage('es');
  assert.equal(reload.mock.callCount(), 1);
  const es = await import('../src/locale.js?override');
  assert.equal(es.language, 'es');
  assert.equal(es.tr('Ouvrir {}','XDP Mail'), 'Abrir XDP Mail');
  stored.clear();
  navigator.language='it-IT';
  const fallback = await import('../src/locale.js?fallback');
  assert.equal(fallback.language, 'fr');
  assert.equal(fallback.tr('Ouvrir {}','XDP Mail'), 'Ouvrir XDP Mail');
});
