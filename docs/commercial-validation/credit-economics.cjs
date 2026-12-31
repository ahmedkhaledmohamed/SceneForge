// Offline scenario calculator. No accounts, payments, provider calls or app imports.
// Run: node docs/commercial-validation/credit-economics.cjs
const assert = require('node:assert/strict');
const fx = 53.55;
const feePct = 0.0275, fixedFee = 3;
const base = fx * 1.05; 
const stress = 65 * 1.05 * 1.25;
const products = [
  ['Entry',149,60,35], ['Creator',299,188,35], ['Pro',499,326,35],
  ['Agency original',1699,1400,115], ['Agency buffer',1699,1200,115], 
  ['Agency price option',1999,1400,115],
  ['Top-up S',199,100,5], ['Top-up M',449,300,10], ['Top-up L',1399,1000,25]
];
const comparators = [
  ['Higgsfield Plus monthly / Wan 3.0',59,1200,7.5],
  ['Higgsfield Plus annual / Wan 3.0',30,1200,7.5],
  ['Higgsfield Ultra annual / Wan 3.0',45,3000,7.5],
  ['Higgsfield Plus monthly / Seedance 2.5',59,1200,35],
  ['Higgsfield Plus annual / Seedance 2.5',30,1200,35],
  ['Higgsfield Ultra annual / Seedance 2.5',45,3000,35],
  ['Kling Standard monthly / Kling 3.0 est.',8.8,660,30],
  ['Kling Pro monthly / Kling 3.0 est.',32.56,3000,30],
  ['Higgsfield Plus annual / Mini hypothetical',30,1200,10]
];
// Integer dollar micro-unit amount to whole internal cost-credit (1 USD cent).
function creditQuote(usdMicros) {
  if (!Number.isSafeInteger(usdMicros) || usdMicros <= 0) throw new Error('Invalid quote');
  return Math.ceil(usdMicros/10000);
}
function margin(price, credits, other, effectiveFx) {
  return (price-price*feePct-fixedFee-other-credits/100*effectiveFx)/price;
}
function attempts(credits, perAttempt) {return Math.floor(credits/perAttempt);}
function costPerKeeper(price, usedAttempts, keeperRate) {
  if (!Number.isFinite(price) || price < 0 || !Number.isFinite(usedAttempts) || usedAttempts<=0 || !Number.isFinite(keeperRate) || keeperRate<=0 || keeperRate>1) return null;
  return price/(usedAttempts*keeperRate);
}
function fmt(x) {return x===null?'unknown':Number(x.toFixed(2));}
function productRows() {
  return products.map(([name,price,credits,other])=>{
    const e=attempts(credits,creditQuote(50000)),p=attempts(credits,creditQuote(384000));
    return {name,price_EGP:price,credits,Economy_attempts:e,Premium_attempts:p,
      EGP_per_Economy:fmt(price/e),EGP_per_Premium:fmt(price/p),
      base_margin_percent:fmt(100*margin(price,credits,other,base)),
      stress_margin_percent:fmt(100*margin(price,credits,other,stress))};
  });
}
function benchmarkRows() {
  return comparators.map(([name,usd,credits,cost])=>{
    const n=attempts(credits,cost),price=usd*fx;
    return {name,EGP_monthly_equivalent:fmt(price),paid_attempts:n,EGP_per_attempt:fmt(price/n),EGP_per_keeper_at_40pct:fmt(costPerKeeper(price,n,.4))};
  });
}
function selfTest(){
  assert.equal(creditQuote(50000),5);
  assert.equal(creditQuote(384000),39);
  assert.equal(creditQuote(480000),48);
  assert.equal(creditQuote(1),1);
  assert.throws(()=>creditQuote(0)); assert.throws(()=>creditQuote(0.2));
  assert.equal(attempts(188,5),37); assert.equal(attempts(1400,39),35);
  assert.equal(attempts(1200,7.5),160); assert.equal(attempts(1200,35),34);
  assert.equal(costPerKeeper(299,37,0),null);
  assert.equal(costPerKeeper(299,0,0.4),null);
  assert.equal(costPerKeeper(100,10,.5),20);
  assert.ok(margin(1699,1200,115,stress)>=.3);
  assert.ok(margin(1999,1400,115,stress)>=.3);
  assert.ok(margin(1699,1400,115,stress)<.3);
  for (const [,p,c,o] of products.slice(-3)) assert.ok(margin(p,c,o,stress)>=.3);
}
if(require.main===module) {
  selfTest(); console.log('Scenario arithmetic checks passed');
  console.table(productRows()); console.table(benchmarkRows());
}
module.exports={creditQuote,margin,attempts,costPerKeeper,productRows,benchmarkRows,selfTest};
