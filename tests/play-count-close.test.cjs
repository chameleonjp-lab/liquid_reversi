'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {readFile}=require('node:fs/promises');
const path=require('node:path');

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
   const batchPrefix='b:',batchUsedKey='used',visibleOnDisk=new Set(['b:'+id]),backupConflicts=new Set(),unreadableLocal=new Set();
   const localStorage={setItem(){}}, forget=async id=>ingress.delete(id), report=()=>{},pump=()=>{};
   let release,entered;
   const capture=new Promise(r=>entered=r), hold=new Promise(r=>release=r);
   const written=[],earlyCalls=[];
   const loadBatch=async()=>({
     record:async (...args)=>{entered();await hold;written.push(args);},
     flush:async early=>earlyCalls.push([early,written.length]),
   });
 `;
 const makeRun=()=>new Function(setup+drain+`
   return async (closing,more)=>{
     const normal=drainIngress(false);await Promise.race([capture,normal.then(()=>{throw new Error('drain stopped before handing off the receipt');})]);
     const req=[normal];
     if(more){
       // One start arrives in memory while the first IndexedDB write is pending.
       ingress.set('12345678-1234-4123-8123-123456789abd',{time:time+1,mode:'pvp'});
       req.push(drainIngress());
     }
     if(closing)req.push(drainIngress(true),drainIngress(true));
     release();await Promise.all(req);
     return {written,earlyCalls,remaining:ingress.size};
   };
 `)();
 for(const [closing,more] of [[false,false],[false,true],[true,false],[true,true]]) {
   // Each run uses a fresh journal and its own held transaction.
   const x=await makeRun()(closing,more);
   const expected=[['liquid_reversi','12345678-1234-4123-8123-123456789abc',1796741970000,'cpu']];
   if(more)expected.push(['liquid_reversi','12345678-1234-4123-8123-123456789abd',1796741970001,'pvp']);
   assert.deepEqual(x.written,expected);
   assert.equal(x.remaining,0);
   assert.deepEqual(x.earlyCalls,closing?[[true,more?2:1]]:[],'after durable move, two close events request one early flush');
 }
}

test('a close during a local receipt move schedules exactly one early send',async()=>{
 const source=await readFile(path.join(__dirname,'../src/game/play-count.js'),'utf8');
 await testCloseWhileMoving(source);
});

test('start discovery without a database list API never commits creation',async()=>{
 const source=await readFile(path.join(__dirname,'../src/game/play-count.js'),'utf8');
 const start=source.indexOf('  async function hasDurableLocalBatch(');
 const end=source.indexOf('\n  function discoverDurableBatch(',start);
 assert.ok(start>=0&&end>start);
 const inspect=new Function('window',
   "const batchDbName='known-batch-db', slug='liquid_reversi', pilotModes=new Set(['cpu','pvp']);"
     +source.slice(start,end)+'; return hasDurableLocalBatch;');
 for (const status of ['missing','pending','list-rejected','read-failure','blocked']) {
   let opened=0, aborted=0, closed=0;
   const error=Object.assign(new Error(status),{name:status==='missing'?'AbortError':'UnknownError'});
   const window={IDBKeyRange:{bound:(...keys)=>keys},indexedDB:{
     open(name){
       assert.equal(name,'known-batch-db'); opened++;
       const cursor={result:{value:{slug:'liquid_reversi',mode:'pvp',total:1,ack:0}}};
       const req={error,transaction:{abort(){aborted++;}},result:{
         objectStoreNames:{contains:name=>name==='buckets'},
         transaction:()=>({objectStore:()=>({openCursor:()=>cursor})}),
         close(){closed++;},
       }};
       queueMicrotask(()=>{
         if(status==='missing'){req.onupgradeneeded({oldVersion:0});req.onerror();return;}
         if(status==='read-failure'){req.onerror();return;}
         if(status==='blocked'){req.onblocked();req.onsuccess();return;}
         req.onsuccess();cursor.onsuccess();
       });
       return req;
     },
   }};
   if(status==='list-rejected') window.indexedDB.databases=async()=>{throw new Error('list denied');};
   const result=inspect(window)();
   if(status==='read-failure')await assert.rejects(result,error);
   else if(status==='blocked') await assert.rejects(result,/batch discovery blocked/);
   else assert.equal(await result,status==='pending'||status==='list-rejected');
   assert.equal(opened,1);
   assert.equal(aborted,status==='missing'?1:0);
   assert.equal(closed,['pending','list-rejected','blocked'].includes(status)?1:0);
 }
});

test('a browser without AbortSignal.timeout keeps a stalled legacy start and can send it again',async()=>{
 const s=await readFile(path.join(__dirname,'../src/game/play-count.js'),'utf8');
 const i=s.indexOf('  function canSendLegacy('),j=s.indexOf('  async function drainLegacy(',i);
 assert.ok(i>=0&&j>i);
 const run=new Function('globalThis',`
   const id='12345678-1234-4123-8123-123456789abc', originTime=1796828399000;
   const pending=new Map([[id,originTime]]),prefix='p:',backupConflicts=new Set(),backupRows=new Map(),unreadableLocal=new Set();
   const minute=60000,endpoint='https://example.invalid/',apiKey='fixture',slug='liquid_reversi';
   const navigator={onLine:true},requests=[];
   let retryState={attempts:0,due:0},now=originTime,deadline,cleared=0,notify;
   const Date={now:()=>now,parse:globalThis.Date.parse};
   const setTimeout=(cb,ms)=>{ if(ms!==8000)throw Error('wrong deadline');deadline=cb;return 1;};
   const clearTimeout=()=>{cleared++;};
   const recover=()=>{};
   const deferLegacy=next=>{retryState=next;};
   const forget=async(id,flag,time)=>{if(time===String(originTime))pending.delete(id);};
   const bodyStarted=new Promise(resolve=>notify=resolve);
   const fetch=async(url,request)=>{requests.push(JSON.parse(request.body));return {ok:true,
     json:()=>{if(requests.length===1){notify();return new Promise(()=>{});}return true;},
   };};
   `+s.slice(i,j)+`
   return async()=>{
    const first=sendOneLegacy(true);await bodyStarted;
    now+=8000;deadline();await first;
    const retained=pending.size,due=retryState.due;
    await sendOneLegacy(true);const before=requests.length;
    now=due;await sendOneLegacy(false);
    return {retained,before,remaining:pending.size,requests,cleared};
   };
 `)({Date,AbortController:undefined,AbortSignal:{}});
 const x=await run();
 assert.deepEqual([x.retained,x.before,x.remaining,x.cleared],[1,1,0,2]);
 assert.deepEqual(x.requests,[{p_play_id:'12345678-1234-4123-8123-123456789abc',p_game_slug:'liquid_reversi'},
  {p_play_id:'12345678-1234-4123-8123-123456789abc',p_game_slug:'liquid_reversi'}]);
});
