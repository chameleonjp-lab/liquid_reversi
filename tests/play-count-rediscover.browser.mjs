import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright');
const source=await readFile(new URL('../src/game/play-count.js',import.meta.url),'utf8');
assert.ok(process.env.LIQUID_LAB_BATCH_JS,'Set LIQUID_LAB_BATCH_JS to the pinned Lab module.');
const lab=await readFile(process.env.LIQUID_LAB_BATCH_JS,'utf8');
// Lab #168 fixes both the common partial-acceptance pacing and the close retry.
assert.equal(createHash('sha256').update(lab).digest('hex'),'38ec6f1973b61e30cf8bd2d47c5993818f299219ed7b8977b372d192bf1a269e');
const laggedLab=lab.replace('export function startPlayBatchInBrowser','function realStartPlayBatchInBrowser') + `
export function startPlayBatchInBrowser(options) {
 const client=realStartPlayBatchInBrowser(options);
 if(!location.search.includes('closing-race')) return client;
 let held=false;
 return {...client, async record(...args) {
  if(!held){held=true;await new Promise(r=>window.finishFirstReceipt=r);}
  return client.record(...args);
 }};
}`;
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
    .replace('const batchLocalStartsEnabled = dailyCountsAvailable();', 'const batchLocalStartsEnabled = '+u.searchParams.has('active')+';')
    +'\nwindow.counter=LabPlayCount;';
   return r.fulfill({body,contentType:'application/javascript'});
  }
  if(u.pathname==='/chameleonjp_lab/play-start-batch.mjs'){
   imports++;
   if(failOnce){failOnce=false;failures++;return r.fulfill({status:503,body:'fixture'});}
   return r.fulfill({body:laggedLab,contentType:'application/javascript'});
  }
  if(u.pathname==='/fixture-seed.mjs')return r.fulfill({body:lab,contentType:'application/javascript'});
  if(u.pathname==='/')return r.fulfill({body:'<script src="/play-count.js'+u.search+'"></script>',contentType:'text/html'});
  return r.abort('blockedbyclient');
 });
 await c.addInitScript(()=>{
   const now=Date.parse(location.search.includes('closing-race')?'2026-12-11T00:00:00Z':'2026-12-08T14:59:30Z')+(location.search.includes('race-reader')?183000:location.search.includes('later')?61000:0);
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
  if(location.search.includes('no-databases')){
   window.fixtureListDbs=indexedDB.databases.bind(indexedDB);
   Object.defineProperty(IDBFactory.prototype,'databases',{value:location.search.includes('reject-list')
     ? async()=>{throw new DOMException('fixture','UnknownError');} : undefined,configurable:true});
  }
  if(!location.search.includes('race-reader'))return;
  const original=IDBFactory.prototype.databases;
  IDBFactory.prototype.databases=async function(){
   if(window.releaseStaleScan)return original.call(this);
   return new Promise(resolve=>{window.releaseStaleScan=()=>resolve([]);});
  };
 });
 const listFailure=process.env.LIQUID_REJECT_DB_LIST==='1'?'&reject-list':'';
 const empty=await c.newPage();
 await empty.goto(origin+'/?no-databases'+listFailure);await empty.waitForFunction(()=>window.counter);
 assert.deepEqual(await empty.evaluate(()=>window.fixtureListDbs()),[]);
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
 const b=await c.newPage();await b.goto(origin+'/?later&no-databases'+listFailure);await b.waitForFunction(()=>window.counter);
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
 // Non-restoration pageshow must not start work. Then exercise restoration
 // as the only wake, not a coincident online or visibility event.
 await foreign.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:false})));
 await new Promise(r=>setTimeout(r,60));
 assert.equal(posted.filter(p=>p.p_game_slug==='liquid_reversi').length,1);
 await foreign.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
 const liquidPosts=()=>posted.filter(p=>p.p_game_slug==='liquid_reversi');
 for(let i=0;i<50&&liquidPosts().length<2;i++) await new Promise(r=>setTimeout(r,30));
 assert.equal(liquidPosts().length,2,'a restored home rediscovers a later record without a network-status change');
 assert.notEqual(liquidPosts()[1].p_producer_id,liquidPosts()[0].p_producer_id,'local modes use independent producers');
 assert.equal(liquidPosts()[1].p_total,1);
 assert.equal(imports,initial+3,'one discovery for the persisted pageshow');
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
 await r.close();
 // localStorage is unavailable for both starts; no later timer is needed
 // to move the second memory-only record into the durable database.
 const race=await c.newPage();await race.goto(origin+'/?active&closing-race');
 await race.waitForFunction(()=>window.counter);
 await race.evaluate(()=>counter.recordLocal('cpu'));
 await race.waitForFunction(()=>typeof finishFirstReceipt==='function');
 await race.evaluate(()=>{
  counter.recordLocal('pvp');
  window.dispatchEvent(new Event('pagehide'));
  window.dispatchEvent(new Event('pagehide'));
  finishFirstReceipt();
 });
 const sameDay=()=>liquidPosts().filter(p=>p.p_play_day==='2026-12-11');
 const raceState=()=>race.evaluate(()=>new Promise((resolve,reject)=>{
  const open=indexedDB.open('chameleonjp-lab-play-start-batch-v2');
  open.onerror=()=>reject(open.error);
  open.onsuccess=()=>{const db=open.result,r=db.transaction('buckets').objectStore('buckets').getAll();r.onsuccess=()=>{db.close();resolve(r.result);};};
 }));
 let saved=[];
 for(let i=0;i<50;i++){
  saved=(await raceState()).filter(x=>x.day==='2026-12-11'&&x.slug==='liquid_reversi');
  if(saved.length===2&&sameDay().length===1&&saved.some(x=>x.ack===1))break;
  await new Promise(r=>setTimeout(r,25));
 }
 assert.deepEqual(saved.map(x=>[x.mode,x.total]).sort(),[['cpu',1],['pvp',1]],
  'both memory-only receipts must reach IndexedDB before exit');
 assert.equal(sameDay().length,1,'the common sender intentionally tries only one early request');
 assert.equal(saved.reduce((n,x)=>n+x.ack,0),1,'the second receipt stays pending for the next wake');
 await race.close();
 const afterClose=await c.newPage();await afterClose.goto(origin+'/?closing-race&later');
 for(let i=0;i<50&&sameDay().length<2;i++) await new Promise(r=>setTimeout(r,30));
 assert.equal(sameDay().length,2,'opening another tab resumes the one outstanding receipt');
 assert.equal(new Set(sameDay().map(p=>p.p_producer_id)).size,2);
 assert.ok(sameDay().every(p=>p.p_total===1));
 await afterClose.close();
 console.log('Recovered exactly one original-day start after marker and journal denial. Empty or foreign-only home is quiet.');
}finally{await browser.close();}


