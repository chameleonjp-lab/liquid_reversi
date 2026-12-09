import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright');
const source=await readFile(new URL('../src/game/play-count.js',import.meta.url),'utf8');

async function testCloseWhileMoving(sourceText) {
 const start=sourceText.indexOf('  async function drainIngress(');
 const end=sourceText.indexOf('\n  function pump(',start);
 assert.ok(start>=0&&end>start,'fixture reads the real drainIngress function');
 const drain=sourceText.slice(start,end);
 const setup=`
   let batchPump, batchRetryAt=0, batchRetryCount=0, timer, ingressClosePending=false;
   const hasUsedBatch=true, slug='liquid_reversi', minute=60000;
   const id='12345678-1234-4123-8123-123456789abc', time=1796741970000;
   const ingress=new Map([[id,{time,mode:'cpu'}]]);
   const batchPrefix='b:',batchUsedKey='used',visibleOnDisk=new Set(['b:'+id]);
   const localStorage={setItem(){}}, forget=id=>ingress.delete(id), report=()=>{},pump=()=>{};
   let release,entered;
   const capture=new Promise(r=>entered=r), hold=new Promise(r=>release=r);
   const written=[],earlyCalls=[];
   const loadBatch=async()=>({
     record:async (...args)=>{entered();await hold;written.push(args);},
     flush:async early=>earlyCalls.push([early,written.length]),
   });
 `;
 const makeRun=()=>new Function(setup+drain+`
   return async closing=>{
     const normal=drainIngress(false);await capture;
     const req=[normal];
     if(closing)req.push(drainIngress(true),drainIngress(true));
     release();await Promise.all(req);
     return {written,earlyCalls,remaining:ingress.size};
   };
 `)();
 for(const closing of [false,true]) {
   // Each run uses a fresh journal and its own held transaction.
   const x=await makeRun()(closing);
   assert.deepEqual(x.written,[['liquid_reversi','12345678-1234-4123-8123-123456789abc',1796741970000,'cpu']]);
   assert.equal(x.remaining,0);
   assert.deepEqual(x.earlyCalls,closing?[[true,1]]:[],'after durable move, two close events request one early flush');
 }
}

await testCloseWhileMoving(source);

assert.ok(process.env.LIQUID_LAB_BATCH_JS,'Set LIQUID_LAB_BATCH_JS to the pinned Lab module.');
const lab=await readFile(process.env.LIQUID_LAB_BATCH_JS,'utf8');
assert.equal(createHash('sha256').update(lab).digest('hex'),'a6067e83dfbd171a49e08924d62139b9d167ea146c52d448b91f05c2d0cf6ba2');
const origin='https://chameleonjp-lab.github.io', posted=[];
const browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:['--no-sandbox']});
try{
 const c=await browser.newContext({serviceWorkers:'block'});
 let imports=0, failOnce=false, failures=0;
 await c.route('**/*',r=>{
  const u=new URL(r.request().url());
  if(u.pathname==='/fixture-rpc/lab_record_play_start_batch_v1'&&u.origin===origin){
   const p=r.request().postDataJSON();posted.push(p);return r.fulfill({json:{status:'accepted',accepted_total:p.p_total}});
  }
  if(u.origin!==origin)return r.abort('blockedbyclient');
  if(u.pathname==='/play-count.js'){
   const body=source.replace(/const endpoint = .*;/,"const endpoint = '/fixture-rpc/lab_record_play_start_v1';")
    .replace(/const apiKey = .*;/,"const apiKey = 'fixture';")
    .replace('const batchLocalStartsEnabled = false;', 'const batchLocalStartsEnabled = '+u.searchParams.has('active')+';')
    +'\nwindow.counter=LabPlayCount;';
   return r.fulfill({body,contentType:'application/javascript'});
  }
  if(u.pathname==='/chameleonjp_lab/play-start-batch.mjs'){
   imports++;
   if(failOnce){failOnce=false;failures++;return r.fulfill({status:503,body:'fixture'});}
   return r.fulfill({body:lab,contentType:'application/javascript'});
  }
  if(u.pathname==='/fixture-seed.mjs')return r.fulfill({body:lab,contentType:'application/javascript'});
  if(u.pathname==='/')return r.fulfill({body:'<script src="/play-count.js'+u.search+'"></script>',contentType:'text/html'});
  return r.abort('blockedbyclient');
 });
 await c.addInitScript(()=>{
   const now=Date.parse('2026-12-08T14:59:30Z')+(location.search.includes('race-reader')?183000:location.search.includes('later')?61000:0);
   let simulated=now;
   Date.now=()=>simulated;
   const originalTimer=window.setTimeout;
   window.setTimeout=(fn,delay,...args)=>{
     if(typeof fn==='function'&&fn.name==='pump'&&location.search.includes('later')){
       return originalTimer(()=>{simulated+=delay;fn(...args)},30);
     }
     return originalTimer(fn,delay,...args);
   };
   const set=Storage.prototype.setItem;
   Storage.prototype.setItem=function(k,v){if(k.startsWith('liquid-reversi:batch-start'))throw new DOMException('fixture','QuotaExceededError');return set.call(this,k,v)};
 });
 await c.addInitScript(()=>{
  if(!location.search.includes('race-reader'))return;
  const original=IDBFactory.prototype.databases;
  IDBFactory.prototype.databases=async function(){
   if(window.releaseStaleScan)return original.call(this);
   return new Promise(resolve=>{window.releaseStaleScan=()=>resolve([]);});
  };
 });
 const empty=await c.newPage();
 await empty.goto(origin+'/');await empty.waitForFunction(()=>window.counter);
 assert.deepEqual(await empty.evaluate(()=>indexedDB.databases()),[]);
 assert.equal(imports,0); assert.equal(posted.length,0);
 await empty.close();
 const a=await c.newPage();await a.goto(origin+'/?active');await a.waitForFunction(()=>window.counter);
 await a.evaluate(()=>window.counter.recordLocal('cpu'));
 await a.waitForFunction(()=> window.indexedDB.databases().then(x=>x.some(d=>d.name==='chameleonjp-lab-play-start-batch-v2')));
 const durable=()=>a.evaluate(()=>new Promise((resolve,reject)=>{
   const q=indexedDB.open('chameleonjp-lab-play-start-batch-v2');
   q.onerror=()=>reject(q.error);
   q.onsuccess=()=>{const db=q.result;const r=db.transaction('buckets').objectStore('buckets').getAll();r.onsuccess=()=>{db.close();resolve(r.result)};};
 }));
 let found=[];for(let i=0;i<60&&!found.length;i++){found=await durable();if(!found.length)await new Promise(r=>setTimeout(r,20));}
 assert.equal(found[0].total,1);
 assert.deepEqual(await a.evaluate(()=>Object.keys(localStorage)),[]);
 assert.equal(posted.length,0);
 // Navigate without pagehide's best-effort sending changing the outcome.
 await c.setOffline(true);await a.close();await c.setOffline(false);
 const initial=imports;failOnce=true;
 const b=await c.newPage();await b.goto(origin+'/?later');await b.waitForFunction(()=>window.counter);
 for(let i=0;i<60&&!posted.length;i++) await new Promise(r=>setTimeout(r,30));
 assert.equal(posted.length,1);
 assert.equal(posted[0].p_game_slug,'liquid_reversi');
 assert.equal(posted[0].p_play_day,'2026-12-08');
 assert.equal(posted[0].p_total,1);
 assert.equal(failures,1);
 assert.equal(imports,initial+2);
 const bState=()=>b.evaluate(()=>new Promise((resolve,reject)=>{
  const h=indexedDB.open('chameleonjp-lab-play-start-batch-v2');
  h.onerror=()=>reject(h.error);
  h.onsuccess=()=>{const db=h.result;const r=db.transaction('buckets').objectStore('buckets').getAll();r.onsuccess=()=>{db.close();resolve(r.result)};};
 }));
 let ack=false;for(let i=0;i<40&&!ack;i++){ack=(await bState()).some(x=>x.slug==='liquid_reversi'&&x.ack===1);if(!ack)await new Promise(r=>setTimeout(r,20));}
 assert.ok(ack);
 await c.setOffline(true);await b.close();await c.setOffline(false);
 const foreign=await c.newPage();await foreign.goto(origin+'/?later');
 await foreign.evaluate(async()=>{
  const m=await import('/fixture-seed.mjs');
  await m.createIndexedPlayOutbox({indexedDB,uuid:()=>crypto.randomUUID()})
    .append('other_game','separate-receipt',Date.now()-180000,'cpu');
 });
 await foreign.reload();await foreign.waitForFunction(()=>window.counter);
 await new Promise(r=>setTimeout(r,210));
 assert.equal(posted.length,1,'no request for a different game from a cold home');
 assert.equal(imports,initial+2,'cold home with only another game pending does not load transport');
 // Keep the home page open across a negative discovery; a second tab can persist later.
 const writer=await c.newPage();await writer.goto(origin+'/?seed-only');
 await writer.evaluate(async()=>{
   const m=await import('/fixture-seed.mjs');
   await m.createIndexedPlayOutbox({indexedDB,uuid:()=>crypto.randomUUID()})
     .append('liquid_reversi','later-tab-receipt',Date.now()-180000,'pvp');
 });
 await writer.close();
 await foreign.evaluate(()=>{window.dispatchEvent(new Event('online'));window.dispatchEvent(new Event('online'));});
 const liquidPosts=()=>posted.filter(p=>p.p_game_slug==='liquid_reversi');
 for(let i=0;i<50&&liquidPosts().length<2;i++) await new Promise(r=>setTimeout(r,30));
 assert.equal(liquidPosts().length,2,'an open home rediscovers a later record without reload');
 assert.notEqual(liquidPosts()[1].p_producer_id,liquidPosts()[0].p_producer_id,'local modes use independent producers');
 assert.equal(liquidPosts()[1].p_total,1);
 assert.equal(imports,initial+3,'one discovery despite two foreground signals');
 // A second wake-up can arrive while a stale first snapshot is still resolving.
 await foreign.close();
 const r=await c.newPage();await r.goto(origin+'/?later&race-reader');
 await r.waitForFunction(()=>typeof window.releaseStaleScan==='function');
 const add=await c.newPage();await add.goto(origin+'/?seed-only');
 await add.evaluate(async()=>{
  const m=await import('/fixture-seed.mjs');
  await m.createIndexedPlayOutbox({indexedDB,uuid:()=>crypto.randomUUID()})
    .append('liquid_reversi','raced-tab-receipt',Date.parse('2026-12-08T14:59:30Z'),'pvp');
 });
 await add.close();
 await r.evaluate(()=>{window.dispatchEvent(new Event('online'));window.releaseStaleScan();});
 for(let i=0;i<60&&liquidPosts().length<3;i++) await new Promise(r=>setTimeout(r,30));
 assert.equal(liquidPosts().length,3,'remember wake-up during the first unresolved snapshot');
 assert.equal(liquidPosts()[2].p_total,2);
 console.log('Recovered exactly one original-day start after marker and journal denial. Empty or foreign-only home is quiet.');
}finally{await browser.close();}


