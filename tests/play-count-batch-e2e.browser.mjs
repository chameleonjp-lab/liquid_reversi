import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, resolve, sep } from 'node:path';
import { browserTestRoot, loadPlaywright } from './browser-test-runtime.mjs';

const { Chromium, WebKit } = (() => {
  const { chromium, webkit } = loadPlaywright(import.meta.url);
  return { Chromium: chromium, WebKit: webkit };
})();
const engine = process.env.BROWSER_ENGINE === 'webkit' ? WebKit : Chromium;
const require = createRequire(import.meta.url);
const { PGlite } = require(process.env.PGLITE_MODULE);
const fixture = process.env.LAB_BATCH_FIXTURE;
assert.ok(fixture, 'use the pinned, isolated Lab fixture');
const moduleSource = await readFile(resolve(fixture, 'play-start-batch.mjs'));
const sql = await readFile(resolve(fixture, 'receiver-only.sql'), 'utf8');
const db = new PGlite();
const root = browserTestRoot(import.meta.url);
const origin = 'https://chameleonjp-lab.github.io';
const prefix = '/liquid_reversi/';
const slug = 'liquid_reversi';
const batch = '/rest/v1/rpc/lab_record_play_start_batch_v1';
const originDb = 'https://mlpnjgezrnhdxsxolyzj.supabase.co';
const day = ms => new Date(ms + 9 * 3600000).toISOString().slice(0, 10);
// The WASM database uses wall time. Test two already elapsed Tokyo dates so
// the case is independent of when the job runs, including near real midnight.
const midnight = Date.parse(day(Date.now()) + 'T00:00:00+09:00') - 86400000;
const aDay = day(midnight - 1000), bDay = day(midnight + 1000);
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.mjs': 'text/javascript', '.png': 'image/png' };
const enabled = 'const batchLocalStartsEnabled = false;';
const browser = await engine.launch(engine === Chromium
  ? { args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] } : {});
const getBuckets = page => page.evaluate(async () => {
  const q = indexedDB.open('chameleonjp-lab-play-start-batch-v2');
  q.onupgradeneeded = () => q.transaction.abort();
  const db = await new Promise((ok,no) => {
    q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error);
  }).catch(err => { if (err.name === 'AbortError') return null; throw err; });
  if (!db) return [];
  try {
    const req = db.transaction('buckets').objectStore('buckets').getAll();
    return await new Promise((ok,no) => { req.onsuccess=()=>ok(req.result);req.onerror=()=>no(req.error); });
  } finally { db.close(); }
});
async function until(read, ok, reason) {
  const end = Date.now() + 12000;
  do {
    const result = await read();
    if (ok(result)) return result;
    await new Promise(r => setTimeout(r,50));
  } while (Date.now() < end);
  assert.fail(reason);
}
async function open(ctx, theme, when) {
  const page=await ctx.newPage();
  await page.goto(origin + prefix + '?theme=' + theme + '&fixture_time=' + when);
  await page.locator('#startGameBtn').waitFor({state:'visible'});
  assert.equal(await page.locator('html').getAttribute('data-theme'),theme);
  return page;
}
async function start(page, mode) {
  await page.locator('[data-mode="' + mode + '"]').click();
  await page.locator('#startGameBtn').click();
  await page.waitForFunction(mode => session.gameState === STATE.PLAYING && session.gameMode === mode,mode);
}
const resume = (p,t) => p.evaluate(t => {
  window.fixtureTime=t; window.fixtureOnline=true; window.dispatchEvent(new Event('online'));
},t);
const accept = async p => (await db.query(
  'select public.lab_record_play_start_batch_v1($1,$2,$3,$4) as result',
  [p.p_producer_id,p.p_game_slug,p.p_play_day,p.p_total]
)).rows[0].result;
const totals = async () => (await db.query(
  'select play_day::text as day,play_count::int as count from private.lab_play_batch_days_v1 order by play_day'
)).rows;
try {
  // Minimal catalog and no credentials, grants or remote database clients.
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema private;
    create table public.games(game_slug text primary key,is_active boolean);
    create table private.lab_counted_start_modes_v1(game_slug text primary key);
    insert into public.games values ('liquid_reversi',true);
    insert into private.lab_counted_start_modes_v1 values ('liquid_reversi');
  `);
  await db.exec(sql);
  await db.query('insert into private.lab_play_batch_modes_v1 values ($1,$2,true)', [slug,aDay]);
  for (const theme of ['ink','cafe','matcha']) for (const mode of ['cpu','pvp']) {
    const ctx = await browser.newContext({viewport:{width:402,height:700},serviceWorkers:'block'});
    const posts=[], legacy=[], handlerErrors=[];
    let lose=true;
    await db.exec('truncate private.lab_play_batch_highwater_v1, private.lab_play_batch_days_v1, private.lab_play_batch_admission_v1');
    try {
      await ctx.addInitScript(() => {
        window.fixtureTime=Number(new URLSearchParams(location.search).get('fixture_time'));
        Date.now=()=>window.fixtureTime;
        window.fixtureOnline=false;
        Object.defineProperty(navigator,'onLine',{get:()=>window.fixtureOnline});
      });
      await ctx.route('**/*', async route => {
        try {
          const r=route.request(), u=new URL(r.url()), cors={
            'access-control-allow-origin':'*','access-control-allow-methods':'POST,OPTIONS',
            'access-control-allow-headers':'apikey,content-type',
          };
          if (u.origin===originDb && u.pathname.startsWith('/rest/v1/rpc/lab_record_play_start')) {
            if (u.pathname!==batch) { legacy.push(u.pathname); return route.abort(); }
            if (r.method()==='OPTIONS') return route.fulfill({status:204,headers:cors});
            assert.equal(r.method(),'POST');
            const p=r.postDataJSON();
            assert.equal(p.p_game_slug,slug);
            const result=await accept(p);
            posts.push({p,result});
            if (lose && p.p_play_day===aDay) { lose=false; return route.abort('failed'); }
            return route.fulfill({json:result,headers:cors});
          }
          if (u.origin!==origin) return route.abort();
          if (u.pathname==='/chameleonjp_lab/play-start-batch.mjs') {
            return route.fulfill({body:moduleSource,contentType:'text/javascript'});
          }
          if (!u.pathname.startsWith(prefix)) return route.abort();
          const path=resolve(root,decodeURIComponent(u.pathname.slice(prefix.length)) || 'index.html');
          if (!path.startsWith(root+sep)) return route.abort();
          let body=await readFile(path).catch(()=>null);
          if (!body) return route.fulfill({status:404});
          if (u.pathname===prefix+'src/game/play-count.js') {
            const source=body.toString();
            assert.equal(source.split(enabled).length,2,'test flag must have exactly one match; never change production');
            body=source.replace(enabled,'const batchLocalStartsEnabled = true;');
          }
          return route.fulfill({body,contentType:mime[extname(path)]||'application/octet-stream'});
        } catch (e) { handlerErrors.push(e); await route.abort().catch(()=>{}); }
      });
      const p=await open(ctx,theme,midnight-1000);
      assert.deepEqual(await getBuckets(p),[],'home must not enroll');
      await start(p,mode);
      await until(()=>getBuckets(p),r=>r.some(x=>x.day===aDay&&x.total===1),'first exact-day start not persisted');
      const q=await open(ctx,theme,midnight-500);
      const sessionId=await p.evaluate(()=>session.gameSessionId);
      await p.locator('#pauseBtn').click();
      assert.equal(await p.evaluate(()=>session.gameState),await p.evaluate(()=>STATE.PAUSED));
      assert.equal((await getBuckets(p))[0].total,1,'opening pause must not add a start');
      // Two real UI start actions compete for the same durable bucket:
      // p restarts its match while q starts a separate match from home.
      await Promise.all([p.locator('#restartBtn').click(),start(q,mode)]);
      await p.waitForFunction(id=>session.gameSessionId===id+1&&session.gameState===STATE.PLAYING,sessionId);
      await until(()=>getBuckets(q),r=>r.some(x=>x.day===aDay&&x.mode===mode&&x.total===3),'concurrent restart/second-tab start not batched exactly once');
      await Promise.all([p.close(),q.close()]);
      const m=await open(ctx,theme,midnight+1000);
      await start(m,mode);
      await until(()=>getBuckets(m),r=>r.some(x=>x.day===bDay&&x.total===1),'post-midnight start not persisted');
      assert.equal(posts.length,0,'offline starts must not POST');
      await resume(m,midnight+120000);
      await until(()=>getBuckets(m),r=>r.some(x=>x.day===aDay&&x.ack===0&&x.attempts===1),'lost ACK was not kept for retry');
      assert.ok(posts.some(x=>x.p.p_play_day===aDay&&x.p.p_total===3&&x.result.status==='accepted'));
      await m.close();

      const n=await open(ctx,theme,midnight+720000);
      const peer=await open(ctx,theme,midnight+720000);
      await Promise.all([resume(n,midnight+720000),resume(peer,midnight+720000)]);
      // IndexedDB picks the earliest due bucket, not the earliest play date.
      // The later calendar day is still due at its initial time; the older
      // day was moved back when its acknowledged response was lost.
      await until(()=>getBuckets(n),r=>r.some(x=>x.day===bDay&&x.ack===1),'reopen skipped the earliest due bucket');
      assert.equal(posts.filter(x=>x.p.p_play_day===aDay).length,1,'retry skipped shared per-mode pacing');
      await Promise.all([resume(n,midnight+781000),resume(peer,midnight+781000)]);
      await until(()=>getBuckets(n), r=>r.length===2&&r.every(x=>x.ack===x.total),'reopen did not finish real browser outbox');
      const firstDay=posts.filter(x=>x.p.p_play_day===aDay);
      assert.deepEqual(firstDay.map(x=>[x.p.p_total,x.result.accepted_total]),[[3,3],[3,3]]);
      assert.equal(firstDay[0].p.p_producer_id,firstDay[1].p.p_producer_id);
      assert.deepEqual(posts.filter(x=>x.p.p_play_day===bDay).map(x=>x.p.p_total),[1]);
      const stale=await accept({...firstDay[0].p,p_total:2});
      assert.deepEqual([stale.status,stale.accepted_total],['accepted',3],'late older total must not lower the watermark');
      assert.deepEqual(await totals(),[{day:aDay,count:3},{day:bDay,count:1}]);
      assert.deepEqual(legacy,[],'pilot local starts must not also send legacy');
      assert.deepEqual(handlerErrors,[]);
      console.log(theme+'/'+mode+': four UI starts including restart + separate tab, two Tokyo days; one lost ACK replay and one stale total without duplicate credit');
    } catch (error) { throw new AggregateError([error,...handlerErrors],theme+'/'+mode); }
    finally { await ctx.close(); }
  }
} finally { await browser.close(); await db.close(); }
