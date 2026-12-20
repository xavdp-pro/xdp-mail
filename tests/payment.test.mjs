import test from 'node:test';
import assert from 'node:assert/strict';
import {checkoutUrl} from '../src/payment.mjs';
test('disabled without product, passes hosted product links',()=>{
  assert.equal(checkoutUrl(''),null);
  const link='https://checkout.dodopayments.com/buy/pdt_example?quantity=1';
  assert.equal(checkoutUrl(link),link);
});
test('rejects invalid and test links in release',()=>{
 for(const url of ['https://checkout.dodopayments.com.example.org/buy/pdt_sample','javascript:void(0)','https://test.checkout.dodopayments.com/buy/pdt_test','https://checkout.dodopayments.com/']) assert.throws(()=>checkoutUrl(url));
});
import {plans} from '../src/payment.mjs';
test('annual and one-time purchases have independent links',()=>{
  const base='https://checkout.dodopayments.com/buy/pdt_';
  const env={VITE_DODO_ANNUAL:base+'annual',VITE_DODO_LIFETIME:base+'once'};
  assert.deepEqual(plans(env).map(x=>x.url),Object.values(env));
  assert.throws(()=>plans({...env,VITE_DODO_LIFETIME:env.VITE_DODO_ANNUAL+'?quantity=1'}));
  assert.ok(plans().every(x=>!x.url));
});
