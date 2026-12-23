import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {browserTestRoot,loadPlaywright} from './browser-test-runtime.mjs';
import {extname, resolve, sep} from 'node:path';
const {chromium,webkit}=loadPlaywright(import.meta.url);
const engine=process.env.BROWSER_ENGINE==='webkit'?webkit:chromium;
const game='https://chameleonjp-lab.github.io';
const root=browserTestRoot(import.meta.url);
const original=Date.parse('2026-12-10T14:59:59Z');
const legacyPrefix='liquid-reversi:pending-start:';
const backupName='chameleonjp-lab:pre-client-start-backup:v1:liquid_reversi';
const startRpc='/rest/v1/rpc/lab_record_play_start_v1';
const browser=await engine.launch(engine===chromium?{executablePath:process.env.CHROMIUM_PATH,args:[
  '--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader',
]}:{executablePath:process.env.WEBKIT_PATH});
const stored = page => page.evaluate(async name => {
  const request=indexedDB.open(name);
  const db=await new Promise((resolve,reject)=>{
    request.onupgradeneeded=()=>request.transaction.abort();
    request.onerror=()=>reject(request.error); request.onsuccess=()=>resolve(request.result);
  }).catch(error=>{ if(error.name==='AbortError')return null; throw error; });
  if(!db)return [];
  try{
    const store=db.transaction('receipts').objectStore('receipts');
    const get=method=>new Promise((resolve,reject)=>{
      const request=store[method](); request.onsuccess=()=>resolve(request.result); request.onerror=()=>reject(request.error);
    });
    const [keys,values]=await Promise.all([get('getAllKeys'),get('getAll')]);
    return keys.map((key,i)=>[key,values[i]]);
  }finally{db.close();}
},backupName);
async function until(read,wanted){
  for(let i=0;i<96;i++){
    const value=await read();
    if(wanted(value))return value;
    await new Promise(resolve=>setTimeout(resolve,25));
  }
  assert.fail('The expected start-journal transition did not occur');
}
async function load(ctx,params) {
  const p=await ctx.newPage(); await p.goto(game+'/liquid_reversi/?'+params);
  await p.locator('#startGameBtn').waitFor({state:'visible'}); return p;
}
try {
  for(const theme of ['ink','cafe','matcha']) for(const mode of ['cpu','pvp']) {
    const ctx=await browser.newContext({viewport:{width:402,height:700},serviceWorkers:'block'});
    const received=[], unexpectedBatch=[];
    let allowAck;
    const race=theme==='matcha' && mode==='pvp';
    await ctx.addInitScript(({original,legacyPrefix})=>{
      const first=new URLSearchParams(location.search).has('fixture_offline');
      const blocked=new URLSearchParams(location.search).has('fixture_backup_denied');
      window.advanceStartClock=0;
      Date.now=()=>original+(first?0:120000)+window.advanceStartClock;
      if(blocked){
        const db=window.indexedDB;
        const nativeTimer=window.setTimeout.bind(window);
        let readable=false;
        Object.defineProperty(window,'indexedDB',{configurable:true,get(){
          if(!readable)throw new DOMException('temporary IndexedDB getter denial','SecurityError');
          return db;
        }});
        window.restoreStartBackup=()=>{readable=true;};
        window.setTimeout=function(callback,delay,...args){
          if(delay===15000&&!window.startBackupRetry){
            window.startBackupRetry=()=>callback(...args);return 0;
          }
          return nativeTimer(callback,delay,...args);
        };
      }
      Object.defineProperty(navigator,'onLine',{get:()=>!first});
      const localPartial=new URLSearchParams(location.search).has('fixture_local_partial');
      const originalRead=Storage.prototype.getItem;
      window.allowStartKeyRead=()=>{window.startKeyReadable=true;};
      Storage.prototype.getItem=function(key){
        if(localPartial&&!window.startKeyReadable&&String(key).startsWith(legacyPrefix))
          throw new DOMException('temporary start key read denial','SecurityError');
        return originalRead.call(this,key);
      };
      const native=Storage.prototype.setItem;
      window.writeFixtureValue=(key,value)=>native.call(localStorage,key,value);
      Storage.prototype.setItem=function(key,value){
        if(String(key).startsWith(legacyPrefix))throw new DOMException('legacy receipt quota','QuotaExceededError');
        return native.call(this,key,value);
      };
      window.startWarnings=[];
      window.addEventListener('lab-play-count-warning',e=>window.startWarnings.push(e.detail.code));
    },{original,legacyPrefix});
    await ctx.route('**/*',async route=>{
      const u=new URL(route.request().url());
      if(u.pathname.endsWith('/lab_record_play_start_batch_v1'))unexpectedBatch.push(u.pathname);
      if(u.pathname===startRpc && u.origin.endsWith('.supabase.co')){
        if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers:{
          'access-control-allow-origin':'*','access-control-allow-methods':'POST,OPTIONS','access-control-allow-headers':'apikey,content-type'}});
        received.push(route.request().postDataJSON());
        if(race)await new Promise(resolve=>{allowAck=resolve;});
        return route.fulfill({json:true,headers:{'access-control-allow-origin':'*'}});
      }
      if(u.origin!==game || !u.pathname.startsWith('/liquid_reversi/'))return route.abort();
      const relative=u.pathname.slice('/liquid_reversi/'.length)||'index.html',path=resolve(root,relative);
      if(!path.startsWith(root+sep)) return route.abort();
      const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png'};
      let body=await readFile(path).catch(()=>null);
      // Exercise the V1 rollback path here. The V2 test uses the unmodified page.
      if(relative==='index.html' && body)body=body.toString().replace('data-counts="daily-v2"','');
      if(!body)return route.fulfill({status:404});
      return route.fulfill({body,contentType:types[extname(path)]||'application/octet-stream'});
    });
    const first=await load(ctx,'fixture_offline&theme='+theme);
    assert.equal(await first.locator('html').getAttribute('data-theme'),theme);
    assert.deepEqual(await stored(first),[]);
    await first.locator('[data-mode="'+mode+'"]').click();
    assert.equal(received.length,0);
    await first.locator('#startGameBtn').click();
    await first.waitForFunction(mode=>session.gameState===STATE.PLAYING&&session.gameMode===mode,mode);
    await first.waitForFunction(()=>window.startWarnings.includes('storage_write_failed'));
    assert.equal(received.length,0);
    const [[key, timestamp]]=await until(()=>stored(first), rows=>rows.length===1);
    assert.equal(timestamp,String(original));
    assert.ok(key.startsWith(legacyPrefix));
    const denied=theme==='ink'&&mode==='cpu';
    const partial=theme==='ink'&&mode==='pvp';
    if(denied||partial)await first.evaluate(([key,timestamp])=>writeFixtureValue(key,timestamp),[key,timestamp]);
    await first.close();
    // Prepare the other game tab before starting the real eight-second request
    // deadline. Only its competing write belongs between the POST and the ACK.
    const third=race?await load(ctx,'fixture_offline&theme='+theme):null;
    const second=await load(ctx,'theme='+theme+(denied?'&fixture_backup_denied':partial?'&fixture_local_partial':''));
    if(denied){
      const deadline=Date.now()+4000;
      while(Date.now()<deadline&&!received.length&&!await second.evaluate(()=>typeof window.startBackupRetry==='function'))await new Promise(r=>setTimeout(r,25));
      assert.equal(received.length,0,'do not hand off a start while IndexedDB may hide another copy');
      assert.equal(await second.evaluate(key=>localStorage.getItem(key),key),timestamp);
      assert.ok(await second.evaluate(()=>typeof window.startBackupRetry==='function'),'retry beginning at 15s');
      await second.evaluate(()=>{
        window.restoreStartBackup();window.advanceStartClock=14999;
        window.dispatchEvent(new Event('online'));
      });
      await second.waitForTimeout(100);
      assert.equal(received.length,0,'online event must not skip the retry deadline');
      await second.evaluate(()=>{
        window.advanceStartClock=15000;window.startBackupRetry();
      });
    }
    if(partial){
      const deadline=Date.now()+4000;
      while(Date.now()<deadline&&!received.length&&!await second.evaluate(()=>window.startWarnings.includes('start_receipt_read_deferred')))await new Promise(r=>setTimeout(r,25));
      assert.equal(received.length,0,'one unreadable LocalStorage key must not be treated as a missing copy');
      assert.deepEqual(await stored(second),[[key,timestamp]],'the unreadable twin must not erase the durable copy');
      await second.evaluate(()=>{window.allowStartKeyRead();window.dispatchEvent(new Event('online'));});
    }
    for(let i=0;i<48&&!received.length;i++)await new Promise(r=>setTimeout(r,50));
    assert.equal(received.length,1,theme+'/'+mode+': after reopen must recover one v1 record');
    assert.equal(received[0].p_game_slug,'liquid_reversi');
    assert.match(received[0].p_play_id,/^[a-f0-9-]{36}$/);
    assert.equal(received[0].p_play_id,key.slice(legacyPrefix.length));
    if(race){
      const updated=String(original+250);
      await third.evaluate(([key,updated])=>writeFixtureValue(key,updated),[key,updated]);
      allowAck();
      await until(()=>stored(second), rows=>rows.length===0);
      assert.equal(await third.evaluate(key=>localStorage.getItem(key),key),updated,'the old ACK must not erase a newer on-disk value');
      await third.close();
    }
    await until(()=>stored(second), rows=>rows.length===0);
    await second.reload();
    await second.waitForLoadState('networkidle');
    assert.equal(received.length,1,'confirmed record must not be resent');
    assert.deepEqual(unexpectedBatch,[], 'new enrollment is OFF');
    await ctx.close();
    console.log(theme+'/'+mode+': 1 original v1 receipt recovered and not resent');
  }
} finally {await browser.close();}
