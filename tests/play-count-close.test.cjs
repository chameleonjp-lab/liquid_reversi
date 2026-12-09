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

test('a close during a local receipt move schedules exactly one early send',async()=>{
 const source=await readFile(path.join(__dirname,'../src/game/play-count.js'),'utf8');
 await testCloseWhileMoving(source);
});
