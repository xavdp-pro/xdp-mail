import test from 'node:test';
import assert from 'node:assert/strict';
import {checkoutUrl,plans} from '../src/payment.mjs';
const link='https://checkout.dodopayments.com/buy/pdt_fixture';
const testLink=link.replace('checkout.','test.checkout.');
const env={VITE_DODO_AI_ENABLED:'true',VITE_DODO_AI_LINK:link,VITE_DODO_AI_EUR_CENTS:'1999'};
test('no sales by default, with stale links or legacy annual and lifetime settings',()=>{
  for(const settings of [{},{VITE_DODO_ANNUAL:link,VITE_DODO_LIFETIME:link},{...env,VITE_DODO_AI_ENABLED:'false'}])
    assert.deepEqual(plans(settings),[]);
});
test('one product, one unit, fixed return location and explicit delivery',()=>{
  for(const value of [link,link+'/',link+'?quantity=1']){
    const offers=plans({...env,VITE_DODO_AI_LINK:value});
    assert.equal(offers.length,1);
    assert.match(offers[0].price,/19,99/);
    assert.match(offers[0].description,/GPL/);
    const url=new URL(offers[0].url);
    assert.equal(url.origin,'https://checkout.dodopayments.com');
    assert.deepEqual(Object.fromEntries(url.searchParams),{quantity:'1',singlePage:'true',redirect_url:'https://mail.xavdp.pro/payment-return'});
  }
});
test('development and live checkout cannot be mixed',()=>{
  assert.throws(()=>plans({...env,DEV:true}));
  assert.throws(()=>plans({...env,VITE_DODO_AI_LINK:testLink}));
  assert.equal(new URL(plans({...env,DEV:true,VITE_DODO_AI_LINK:testLink})[0].url).hostname,'test.checkout.dodopayments.com');
});
test('reject non-product links and arbitrary parameters',()=>{
  for(const value of [link+'?quantity=2',link+'?email=test',link+'#x',link+'?redirect_url=https://example.test',link.replace('.com/','.com.example.test/'),link.replace('https://','https://user@'),'javascript:void(0)',42])
    assert.throws(()=>checkoutUrl(value));
});
test('enabled checkout requires a price and a product',()=>{
  for(const cents of ['',0,123,'0','-1','1.99','01','10000000',undefined])
    assert.throws(()=>plans({...env,VITE_DODO_AI_EUR_CENTS:cents}));
  assert.throws(()=>plans({...env,VITE_DODO_AI_LINK:''}));
});
