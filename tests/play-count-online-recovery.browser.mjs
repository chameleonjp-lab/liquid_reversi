import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {extname,resolve,sep} from 'node:path';
const {chromium,webkit}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright');
const engine=process.env.BROWSER_ENGINE==='webkit'?webkit:chromium;
const root=resolve(process.env.GAME_ROOT||new URL('..',import.meta.url).pathname);
const host='https://chameleonjp-lab.github.io', prefix='/liquid_reversi/';
const seatKey='liquid-reversi-seat-v1', receiptPrefix='liquid-reversi:pending-start:';
const round1='17811f46-44ed-4342-a37d-ea55b91d17f1',round2='2e47753e-7d1e-47e1-b4cb-5ecd75b8551d';
const browser=await engine.launch(engine===chromium?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']}:{});
try {
 const ctx=await browser.newContext({viewport:{width:402,height:700},serviceWorkers:'block'});
 const sockets=[];
 await ctx.routeWebSocket('**/*',ws=>sockets.push(ws));
 await ctx.route('**/*',async route=>{
  const u=new URL(route.request().url());
  if(u.hostname==='liquid-reversi-online.chameleonjp-lab.workers.dev' && u.pathname==='/rooms')return route.fulfill({json:[],headers:{'access-control-allow-origin':'*'}});
  if(u.origin!==host || !u.pathname.startsWith(prefix))return route.abort();
  const path=resolve(root,u.pathname.slice(prefix.length)||'index.html');
  if(!path.startsWith(root+sep))return route.abort();
  const body=await readFile(path).catch(()=>null);
  if(!body)return route.fulfill({status:404});
  const types={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
  return route.fulfill({body,contentType:types[extname(path)]||'application/octet-stream'});
 });
 const load=async (snapshot,denyRecent=false)=>{
  const page=await ctx.newPage();
  await page.addInitScript(({seatKey,snapshot,denyRecent})=>{
   Object.defineProperty(navigator,'onLine',{get:()=>false});
   localStorage.setItem('liquid_reversi_low_graphics','1');
   if(snapshot)sessionStorage.setItem(seatKey,snapshot);
   if(denyRecent){
    const nativeSet=Storage.prototype.setItem;
    Storage.prototype.setItem=function(key,value){
     if(this===localStorage && key===seatKey+'-recent')throw new DOMException('fixture denies only the recent-seat hint','QuotaExceededError');
     return nativeSet.call(this,key,value);
    };
   }
  },{seatKey,snapshot,denyRecent});
  await page.goto(host+prefix);
  await page.waitForFunction(()=>typeof OnlineRoom==='object'&&typeof BoardRules==='object');
  return page;
 };
 const keys=page=>page.evaluate(prefix=>Object.keys(localStorage).filter(k=>k.startsWith(prefix)).sort(),receiptPrefix);
 const waitSocket=async n=>{
  for(let i=0;i<80&&!sockets[n];i++)await new Promise(resolve=>setTimeout(resolve,35));
  assert.ok(sockets[n],'isolated socket '+n+' opened');
  return sockets[n];
 };
 const waitSeat=(page,round,pending)=>page.waitForFunction(({key,round,pending})=>{
   const seat=JSON.parse(sessionStorage.getItem(key));return seat?.round===round&&Boolean(seat.pendingPlayId)===pending;
 },{key:seatKey,round,pending},{timeout:5000});
 const a=await load();
 const board=await a.evaluate(()=>BoardRules.createCanonicalState(6));
 const update=(socket,phase,round,role='host')=>socket.send(JSON.stringify({phase,round,role,code:'1234',board,color:1,winner:null,turnMs:20000}));
 await a.locator('[data-mode="online"]').click();
 await a.locator('#createRoomBtn').click();
 await a.locator('#onlinePickBlackBtn').click();
 let s=await waitSocket(0);
 update(s,'waiting',round1); await waitSeat(a,round1,true); assert.deepEqual(await keys(a),[]);
 update(s,'playing',round1); await waitSeat(a,round1,false); assert.equal((await keys(a)).length,1);
 update(s,'finished',round1);
 const prior=await a.evaluate(key=>sessionStorage.getItem(key),seatKey);
 await a.close();
 const first=await load(prior);
 s=await waitSocket(1);
 update(s,'waiting',round2); await waitSeat(first,round2,true);
 assert.equal((await keys(first)).length,1);
 update(s,'playing',round2); await waitSeat(first,round2,false);
 assert.equal((await keys(first)).length,2);
 await first.close();
 const stale=await load(prior);
 s=await waitSocket(2);
 update(s,'playing',round2); await waitSeat(stale,round2,false);
 assert.equal((await keys(stale)).length,2,'same referee round after stale session restore should not mint a third receipt');
 await stale.close();
 for(const [variant,round] of [
  ['denied','e3b79276-06d0-46c8-9880-e5972ed2277a'],
  ['overwritten','94b21140-d3ed-4409-8f00-7f5298d8e3a2'],
 ]){
  const before=sockets.length;
  const first=await load(prior,variant==='denied');
  const initial=await keys(first);
  const a=await waitSocket(before);
  update(a,'waiting',round);await waitSeat(first,round,true);
  assert.deepEqual(await keys(first),initial,'a waiting rematch is not counted');
  update(a,'playing',round);await waitSeat(first,round,false);
  const expected=[...initial,receiptPrefix+round].sort();
  assert.deepEqual(await keys(first),expected);
  if(variant==='overwritten')await first.evaluate(({key,round})=>{
   localStorage.setItem(key+'-recent',JSON.stringify({
    key:'seat-'+'f'.repeat(32),code:'5678',role:'host',round,expires:Date.now()+60000,
   }));
  },{key:seatKey,round});
  const other=await load(prior,variant==='denied');
  update(await waitSocket(before+1),'playing',round);await waitSeat(other,round,false);
  assert.deepEqual(await keys(other),expected,'same rematch must use one key when the navigation hint is '+variant);
  await first.close();await other.close();
 }
 console.log('Actual game page: the same referee rematch keeps one start key even when a recent-seat write fails or another room replaces it.');
 await ctx.close();
} finally {await browser.close();}
