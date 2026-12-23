import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const source = await readFile(new URL("../src/game/play-count.js", import.meta.url), "utf8");
assert.match(source, /const batchLocalStartsEnabled = dailyCountsAvailable\(\);/);
const actualImport = 'import("/chameleonjp_lab/play-start-batch.mjs")';
assert.equal(source.split(actualImport).length, 2);
const retryImport = 'import("/chameleonjp_lab/play-start-batch.mjs?retry=" + batchImportAttempt)';
const legacy = "liquid-reversi:pending-start:";
const journal = "liquid-reversi:batch-start:v2:";
const used = "liquid-reversi:batch-start-used:v2";
const retry = "liquid-reversi:pending-start-retry:v2";
const id = n => "00000000-1111-4000-8000-" + String(n).padStart(12, "0");
const time = Date.parse("2026-12-06T14:59:59.000Z");
let idSerial = 10000;
const drain = async () => { for (let i = 0; i < 10; i++) await new Promise(resolve => setImmediate(resolve)); };

function tab({ disk = new Map(), active = false, online = true, ready = true, accept = true,
  durable = new Map(), clock = {ms:time}, leaveWarnings = [], moduleFailure = false,
  cacheImportFailure = false, lock = {busy:false}, origin = "https://chameleonjp-lab.github.io",
  nextUUID = () => id(++idSerial), onBatchRecord = () => {}, mutateSource = source => source } = {}) {
  const listeners = {}, documentListeners = {}, timers = new Map(), calls = [], flushes = [];
  let timer = 0, imports = 0, retryAfter = "";
  const failedImports = new Set();
  class FakeDate extends Date {static now(){return clock.ms;}}
  const window = {addEventListener:(k,cb)=>listeners[k]=cb,dispatchEvent:event=>leaveWarnings.push(event.detail.code)};
  const state = {H:0,P:1,PAUSED:2,GAMEOVER:3,ANIMATING:4};
  state.HOME=state.H; state.PLAYING=state.P;
  const classList = {remove(){},add(){}};
  const element = {classList};
  const navigator = {onLine:online,locks:{request:async (_name,_opts,cb)=>{
    if(lock.busy)return cb(null);
    lock.busy=true;
    try{return await cb({});}finally{lock.busy=false;}
  }}};
  const context = vm.createContext({
    window, document:{visibilityState:"visible",getElementById:()=>element,addEventListener:(k,cb)=>documentListeners[k]=cb},
    STATE:state, LiquidAudio:{ensureAudio(){},stopResultAudio(){}}, HomeFluid:{setVisible(){},resizeHomeFluid(){}},
    ErrorNotice:{showError(){}}, Results:{closeBoardReview(){}}, ResultsShare:{clear(){}},
    BoardRules:{initBoardBuffer(){}},
    GameUI:{updateHud(){},updateCanvasInteractivity(){},refreshHomeSelections(){}},
    BoardView:{ready:true,init(){return this.ready;},rebuildBoardMeshes(){},clearDrop(){},resetRipples(){},
      syncDataTexture(){},updateCameraTarget(){},updateCellLabels(){}},
    session:{themeMode:"ink",gameMode:"cpu",cpuTimerId:null,gameSessionId:0,boardSize:6,homeRuleMode:"standard",humanColor:1,
      board:new Int8Array(36),displayBoard:new Int8Array(36),prevBoard:new Int8Array(36),cellAge:new Float32Array(36),
      cellEnergy:new Float32Array(36),cellBounce:new Float32Array(36),cellMixProgress:new Float32Array(36)},
    navigator, location:{origin},
    crypto:{randomUUID:nextUUID}, Date:FakeDate, AbortSignal,
    Math: Object.assign(Object.create(Math),{random:()=>0}),
    CustomEvent:class{constructor(_name,options){this.detail=options.detail;}},
    localStorage:{get length(){return disk.size;},key:i=>[...disk.keys()][i]??null,
      getItem:k=>disk.get(k)??null,setItem:(k,v)=>disk.set(k,v),removeItem:k=>disk.delete(k)},
    setTimeout:(fn,delta)=>{timers.set(++timer,{fn,delta});return timer;},clearTimeout:n=>timers.delete(n),
    fetch:async (endpoint,options)=>{
      const body = JSON.parse(options.body);
      const multiple = Array.isArray(body.p_play_ids);
      assert.ok(endpoint.endsWith(multiple ? "/lab_record_play_start_list_v1" : "/lab_record_play_start_v1"));
      calls.push(body);
      if (typeof accept === "function") return accept(body);
      return {ok:true,json:async()=>multiple && accept === true ? body.p_play_ids : accept,headers:{get:()=>retryAfter}}
    },
    fixtureImport:async(attempt=0)=>{
      imports++;
      if(moduleFailure || failedImports.has(attempt)){
        if(cacheImportFailure)failedImports.add(attempt);
        throw new Error("module_missing");
      }
      return {startPlayBatchInBrowser({endpoint}){
        assert.match(endpoint, /lab_record_play_start_batch_v1$/);
        return {record:async (slug,playId,startedAt,mode)=>{
          if(!ready) throw new Error("IDB temporarly unavailable");
          onBatchRecord({slug,playId,startedAt,mode});
          if(durable.has(playId))return false;
          durable.set(playId,{slug,startedAt,mode});
          return true;
        },flush:async value=>flushes.push(value)};
      }};
    }
  });
  vm.runInContext(mutateSource(source).replace(actualImport,"fixtureImport()").replace(retryImport,"fixtureImport(batchImportAttempt)")
    .replace("const batchLocalStartsEnabled = dailyCountsAvailable();",`const batchLocalStartsEnabled = ${active};`)
    + "\nglobalThis.counter = LabPlayCount;",context);
  return {context,record:uuid=>context.counter.record(uuid),recordLocal:mode=>context.counter.recordLocal(mode), calls,disk,clock,durable,flushes,
    activate:()=>{navigator.onLine=true;listeners.online?.();},
    visible:()=>documentListeners.visibilitychange?.(), hide:()=>listeners.pagehide?.(),
    setAccept:value=>accept=value, setReady:value=>ready=value, setModuleFailure:value=>moduleFailure=value,
    setRetry:value=>retryAfter=value,get imports(){return imports;}};
}

// Rollback fixture never hits its v2 even for local actual matches.
{
  const a = tab();
  a.recordLocal("cpu"); a.recordLocal("pvp");
  await drain();
  assert.equal(a.imports,0);assert.equal(a.calls.length,0);
  assert.equal([...a.disk.keys()].filter(k=>k.startsWith(legacy)).length,2);
  a.clock.ms += 60000; a.visible();
  await drain();
  assert.equal(a.calls.length,1);
  assert.equal([...a.disk.keys()].filter(k=>k.startsWith(legacy)).length,0);
  assert.equal(a.calls[0].p_play_ids.length,2);
  a.visible(); await drain();
  assert.equal(a.calls.length,1,"visibility cannot bypass throttle");
}
{
  // Retain a valid backlog older than seven days and larger than the old cap.
  const disk=new Map();
  for(let i=1;i<=90;i++)disk.set(legacy+id(i),String(time-90*86400000+i));
  const a=tab({disk,accept:false});await drain();
  assert.equal(a.calls.length,1);
  assert.equal(a.calls[0].p_play_ids[0],id(1));
  assert.equal([...disk.keys()].filter(k=>k.startsWith(legacy)).length,90);
  assert.equal(JSON.parse(disk.get(retry)).attempts,1);
  const b=tab({disk,clock:a.clock});await drain();
  assert.equal(b.calls.length,0,"reload preserves throttle");
  b.clock.ms += 60000; b.visible();await drain();
  assert.equal(b.calls.length,1);assert.equal(b.calls[0].p_play_ids[0],id(1));
  assert.equal([...disk.keys()].filter(k=>k.startsWith(legacy)).length,74);
}
{
  // Separate transport ownership for the same installation; old queued UUIDs
  // remain v1. New local start is kept if IDB not ready, across date/reload.
  const disk=new Map([[legacy+id(92),String(time-100)]]);
  const a=tab({disk,active:true,online:false,ready:false});await drain();
  a.recordLocal("cpu");
  a.record(id(93)); // Explicit UUID originated at online host true start.
  await drain();
  const saved=[...disk.entries()].find(([key])=>key.startsWith(journal));
  assert.ok(saved);assert.deepEqual(JSON.parse(saved[1]),{time,mode:"cpu"});
  assert.equal(disk.get(used),"1");assert.equal(a.calls.length,0);
  assert.equal(a.durable.size,0);
  const b=tab({disk,active:false,online:false,clock:{ms:time+3000},durable:a.durable});
  await drain();
  assert.equal(b.durable.size,1);
  assert.deepEqual(b.durable.get(saved[0].slice(journal.length)),{slug:"liquid_reversi",startedAt:time,mode:"cpu"},"original day and explicit mode survive midnight");
  assert.equal(disk.has(saved[0]),false);assert.equal(disk.has(legacy+id(92)),true);
  assert.equal(disk.has(legacy+id(93)),true,"online receipt stays v1");
  b.hide();await drain();assert.deepEqual(b.flushes,[true]);
  b.activate();await drain();assert.equal(b.calls.length,0,"earlier v1 deferral remains");
  b.clock.ms += 60000;b.visible();await drain();
  assert.equal(b.calls[0].p_play_ids[0],id(92));
}
{
  // Journal survives a module error; it is never converted to v1.
  const disk=new Map(),warnings=[];
  const a=tab({disk, active:true, moduleFailure:true, leaveWarnings:warnings});
  a.recordLocal("cpu");await drain();
  assert.equal([...disk.keys()].filter(x=>x.startsWith(journal)).length,1);
  assert.equal(a.calls.length,0);
  assert.ok(warnings.includes("batch_ingress_deferred"));
}
{
  // Pending-old and fresh adapters in two tabs observe the same persisted ack.
  const disk=new Map([[legacy+id(91),String(time-200)]]);
  const lock={busy:false};const a=tab({disk,lock});const b=tab({disk,lock});await drain();
  assert.equal(a.calls.length+b.calls.length,1);
  assert.equal(disk.has(legacy+id(91)),false);
  a.clock.ms+=60000;b.clock.ms+=60000;a.visible();b.visible();await drain();
  assert.equal(a.calls.length+b.calls.length,1);
}
{
  const a=tab({active:true,origin:"http://127.0.0.1"});
  a.recordLocal("cpu");await drain();assert.equal(a.calls.length,0);assert.equal(a.imports,0);
}
// Execute the actual start and reset transitions, with mocked graphics/storage and no network.
{
  const matchSource=await readFile(new URL("../src/game/match.js",import.meta.url),"utf8");
  const themeSource=await readFile(new URL("../src/game/cafe-theme.js",import.meta.url),"utf8");
  for(const theme of ["ink","cafe","matcha"]){
    const a=tab({active:true,online:false}); const c=a.context;
    vm.runInContext(themeSource,c);
    vm.runInContext(matchSource + "\nglobalThis.match=Match;",c);
    c.session.themeMode=theme;
    for(const mode of ["cpu","pvp"]){
      c.session.gameMode=mode;
      const before=a.durable.size;
      c.BoardView.ready=false;
      c.match.startGame();await drain();
      assert.equal(a.durable.size,before,"failed renderer init never counts");
      c.BoardView.ready=true;
      c.match.startGame();await drain();
      assert.equal(a.durable.size,before+1,theme+" "+mode+" start");
      c.match.resetGame();await drain();
      assert.equal(a.durable.size,before+2,theme+" "+mode+" restart");
      c.match.returnToHome();await drain();
      assert.equal(a.durable.size,before+2,"returning to home does not count");
    }
    assert.deepEqual([...a.durable.values()].map(x=>x.mode),["cpu","cpu","pvp","pvp"]);
    c.session.gameMode="online";c.match.resetGame({ruleMode:"standard"});await drain();
    assert.equal(a.durable.size,4,"online Match.resetGame not counted by this pilot");
    assert.equal(a.calls.length,0);
  }
  console.log("Three themes: 12 local starts/restarts; 0 failed starts, home returns or online resets counted on local path.");
}
// Force the pilot on only in the VM, then reload with the default-off build
// to prove recovery, not new enrollment, is what attaches the receiver.
{
  const matchSource=await readFile(new URL("../src/game/match.js",import.meta.url),"utf8");
  const themeSource=await readFile(new URL("../src/game/cafe-theme.js",import.meta.url),"utf8");
  const beforeMidnight=Date.parse("2026-12-06T14:59:59.999Z");
  const cpuId=id(901),pvpId=id(902),legacyId=id(903);
  const slug="liquid_reversi";
  const expected=[
    {slug,playId:cpuId,startedAt:beforeMidnight,mode:"cpu",day:"2026-12-06"},
    {slug,playId:pvpId,startedAt:beforeMidnight+1,mode:"pvp",day:"2026-12-07"}
  ];
  async function recoverAfterMidnight(mutateSource){
    const disk=new Map(),clock={ms:beforeMidnight-120000};
    const old=tab({disk,clock,online:false});
    old.record(legacyId);await drain();
    assert.equal(disk.get(legacy+legacyId),String(clock.ms));
    assert.equal(old.calls.length,0);
    assert.equal(old.imports,0);

    clock.ms=beforeMidnight;
    const issued=[cpuId,pvpId],warnings=[];
    const outgoing=tab({disk,clock,active:true,online:false,moduleFailure:true,leaveWarnings:warnings,
      nextUUID:()=>{assert.ok(issued.length,"only actual starts may generate an identity");return issued.shift();}});
    const c=outgoing.context;
    vm.runInContext(themeSource,c);
    vm.runInContext(matchSource+"\nglobalThis.match=Match;",c);
    assert.equal(outgoing.imports,1,"pilot boot starts the first module load");
    assert.deepEqual(warnings,[],"the CPU start runs before the first load failure is handled");
    for(const {mode,playId,startedAt} of expected){
      clock.ms=startedAt;
      c.session.gameMode=mode;
      c.match.startGame();await drain();
      assert.equal(c.session.gameState,c.STATE.PLAYING);
      assert.equal(c.session.gameMode,mode);
      assert.deepEqual(JSON.parse(disk.get(journal+playId)),{time:startedAt,mode});
      assert.equal(outgoing.imports,1,"failure backoff spans midnight");
      assert.ok(warnings.includes("batch_ingress_deferred"));
      assert.equal(outgoing.durable.size,0,"neither start reached the unattached module");
      c.match.returnToHome();
      assert.equal(c.session.gameState,c.STATE.HOME);
    }
    assert.deepEqual(issued,[]);
    assert.equal(outgoing.calls.length,0);
    assert.equal(disk.get(legacy+legacyId),String(beforeMidnight-120000));

    const observed=[];
    const reloaded=tab({disk,clock:{ms:beforeMidnight+45000},mutateSource,
      onBatchRecord:record=>observed.push({...record,
        day:new Date(record.startedAt+9*3600000).toISOString().slice(0,10)})});
    await drain();
    assert.equal(reloaded.imports,1,"the module attached in a fresh runtime");
    assert.deepEqual(reloaded.calls.map(body=>body.p_play_ids??[body.p_play_id]),[[legacyId]],
      "only the pre-switch legacy receipt takes v1");
    assert.equal(disk.has(legacy+legacyId),false,"v1 acknowledged the legacy receipt");
    assert.equal(disk.has(journal+cpuId),false,"the new receiver acknowledged the CPU receipt");
    assert.equal(disk.has(journal+pvpId),false,"the new receiver acknowledged the same-device receipt");
    reloaded.visible();await drain();
    return {observed,durable:reloaded.durable};
  }

  const verify=({observed,durable})=>{
    assert.deepEqual([...observed].sort((a,b)=>a.playId.localeCompare(b.playId)),expected,
      "receiver must see the original start tuple and JST day");
    assert.deepEqual([...durable.keys()].sort(),[cpuId,pvpId],"the ACKs must be for two separately retained IDs");
  };
  verify(await recoverAfterMidnight());

  for(const [field,args] of Object.entries({
    id:"slug, crypto.randomUUID(), time, mode",
    mode:"slug, id, time, session.gameMode",
    timestamp:"slug, id, Date.now(), mode"
  })){
    const mutated=await recoverAfterMidnight(code=>{
      const handoff="await batch.record(slug, id, time, mode);";
      assert.equal(code.split(handoff).length,2);
      return code.replace(handoff,"await batch.record("+args+");");
    });
    assert.throws(()=>verify(mutated),{code:"ERR_ASSERTION",message:/original start tuple and JST day/},
      "reconstructing the saved "+field+" must fail the receiver check");
  }
  console.log("Exact JST midnight: real CPU/PvP transitions, reload, separate ACKs, v1 isolation and three negative controls");
}
{
  // A timestamp-only ingress from the dormant earlier pilot cannot safely be
  // attributed to either mode, and must not be sent on either transport.
  const disk = new Map([[journal+id(55),String(time)],[used,"1"]]), warnings=[];
  const a=tab({disk,active:false,leaveWarnings:warnings});
  await drain();
  a.visible();await drain();
  assert.equal(a.durable.size,0);assert.equal(a.calls.length,0);
  assert.equal(disk.get(journal+id(55)),String(time));
  assert.deepEqual(warnings,["batch_ingress_mode_unknown"]);
}
console.log("PASS: off by default, v1 backlog (90 entries; 90d), false/reload, online-v1 vs local v2, durable ingress across JST midnight, close flush, module outage, two tabs/ack, non-production origin; zero network");


{
  const disk = new Map(), clock = {ms:time}, lock = {busy:false};
  const a = tab({disk,clock,lock}), b = tab({disk,clock,lock});
  a.record(id(999)); a.record(id(1000)); await drain();
  assert.equal(a.calls.length,0,"foreground does not skip coalescing wait");
  a.hide(); b.hide(); await drain();
  assert.equal(a.calls.length+b.calls.length,1,"same-epoch pagehide tries one first send across tabs");
  assert.equal(disk.has(legacy+id(999)),false,"first send acknowledged");
  assert.equal(disk.has(legacy+id(1000)),false,"both IDs acknowledged by a single list");
  a.hide(); b.hide(); await drain();
  assert.equal(a.calls.length+b.calls.length,1,"repeated hide cannot bypass reservation/cooldown");
  clock.ms += 60001; b.visible(); await drain();
  assert.equal(a.calls.length+b.calls.length,1,"nothing left to resend");
}
{
  const disk = new Map(), clock = {ms:time};
  const a = tab({disk,clock,accept:false}); a.setRetry("180");
  a.record(id(992)); a.hide(); await drain();
  assert.equal(a.calls.length,1);
  assert.equal(disk.has(legacy+id(992)),true,"ambiguous rejection retains start");
  const b = tab({disk,clock}); await drain();
  b.hide(); clock.ms += 179999; b.hide(); await drain();
  assert.equal(b.calls.length,0,"reload/pagehide cannot skip Retry-After");
  clock.ms += 2; b.hide(); await drain();
  assert.equal(b.calls.length,1,"Retry-After becomes eligible");
}
{
  const a = tab({online:false}); a.record(id(993)); a.hide(); await drain();
  assert.equal(a.calls.length,0,"offline cannot force request");
  assert.equal(a.disk.has(legacy+id(993)),true,"offline close keeps durable ID");
}
console.log("first-only close, cooldown, Retry-After, reload and offline closure verified");

{
  const a=tab({active:true,moduleFailure:true,cacheImportFailure:true});
  a.recordLocal("pvp");
  await drain();
  const pending = [...a.disk.keys()].find(key=>key.startsWith(journal));
  assert.ok(pending);
  a.setModuleFailure(false);
  a.clock.ms += 2000;
  a.recordLocal('cpu');
  const later=[...a.disk.keys()].find(key=>key.startsWith(journal)&&key!==pending);
  assert.ok(later);
  a.clock.ms += 27999;
  a.visible(); await drain();
  assert.equal(a.imports,1);
  assert.equal(a.durable.size,0);
  a.clock.ms += 1;
  a.visible(); await drain();
  assert.equal(a.imports,2);
  assert.deepEqual(a.durable.get(pending.slice(journal.length)),{slug:"liquid_reversi",startedAt:time,mode:"pvp"});
  assert.equal(a.disk.has(pending),false);
  assert.deepEqual(a.durable.get(later.slice(journal.length)),{slug:'liquid_reversi',startedAt:time+2000,mode:'cpu'});
  assert.equal(a.disk.has(later),false);
  a.visible(); a.hide(); await drain();
  assert.equal(a.imports,2);
  assert.equal(a.durable.size,2);
  assert.equal(a.calls.length,0);
}
console.log("cached start module failure recovered without old transport or early retry");

{
  const disk=new Map(),clock={ms:time},server=new Set();
  const a=tab({disk,clock,online:false,accept:async body=>{
    for(const key of body.p_play_ids)server.add(key);
    throw Error('ack lost');
  }});
  for(let i=1;i<=18;i++)a.record(id(i));
  clock.ms+=60001;a.activate();await drain();
  assert.equal(a.calls.length,1);
  assert.equal(server.size,16);
  assert.equal([...disk.keys()].filter(k=>k.startsWith(legacy)).length,18);
  clock.ms+=60001;
  const b=tab({disk,clock,accept:async body=>{
    body.p_play_ids.forEach(key=>server.add(key));
    return {ok:true,json:async()=>body.p_play_ids.slice(1).reverse()};
  }});
  await drain();
  assert.deepEqual(b.calls[0],a.calls[0]);
  assert.equal(server.size,16);
  assert.deepEqual([...disk.keys()].filter(k=>k.startsWith(legacy)),[1,17,18].map(i=>legacy+id(i)));
  for(const invalid of [[id(1),id(99)],[id(1),id(1)],true,null]){
    clock.ms=JSON.parse(disk.get(retry)).due;
    b.setAccept(async()=>({ok:true,json:async()=>invalid})); b.visible();await drain();
    assert.equal([...disk.keys()].filter(k=>k.startsWith(legacy)).length,3);
  }
  clock.ms=JSON.parse(disk.get(retry)).due;
  b.setAccept(async body=>{body.p_play_ids.forEach(key=>server.add(key));return {ok:true,json:async()=>body.p_play_ids};});
  b.visible();await drain();
  assert.equal(server.size,18);
  assert.equal([...disk.keys()].filter(k=>k.startsWith(legacy)).length,0);
}
{
  const disk=new Map([[legacy+id(1),String(time)],[legacy+id(2),String(time)]]);
  const a=tab({disk,accept:async()=>({ok:false,status:404})});await drain();
  assert.equal(a.calls.length,1);assert.equal(disk.has(legacy+id(1)),true);
  a.setAccept(true);a.clock.ms+=60001;a.visible();await drain();
  assert.equal(a.calls[1].p_play_id,id(1));
  assert.equal(disk.has(legacy+id(2)),true);
}

// Ten-second polling must not round every busy reply to the same retry tick.
for (const size of [1, 8]) {
  const ticks = new Set();
  for (const sample of [0, .25, .5, .75, .999999]) {
    const disk = new Map(), clock = {ms:time};
    const a = tab({disk,clock,accept:size === 1 ? false : []});
    a.context.Math.random = () => sample;
    for(let i=1;i<=size;i++) a.record(id(i));
    clock.ms += 59999; a.visible(); await drain();
    assert.equal(a.calls.length,0);
    clock.ms++; a.visible(); await drain();
    assert.equal(a.calls.length,1);
    const {due,attempts} = JSON.parse(disk.get(retry));
    assert.equal(attempts,1);
    assert.equal(due-clock.ms,120000+Math.floor(sample*240000));
    ticks.add(Math.ceil((due-clock.ms)/10000));
    for(let i=1;i<=size;i++) assert.equal(disk.get(legacy+id(i)),String(time));
    const b = tab({disk,clock});
    clock.ms = due-1; a.hide(); b.hide(); await drain();
    assert.equal(a.calls.length+b.calls.length,1,'reload and pagehide cannot shorten a busy wait');
    clock.ms++; b.visible(); await drain();
    assert.deepEqual(b.calls,a.calls,'the same IDs are retried together');
    assert.equal([...disk.keys()].filter(k=>k.startsWith(legacy)).length,0);
  }
  assert.equal(ticks.size,5);
}
{
  const a = tab({accept:false});
  a.context.Math.random = () => .5;
  a.record(id(101)); a.hide(); await drain();
  for(const [i,minutes] of [4,8,11.5,13.5,13.5].entries()) {
    const {due,attempts} = JSON.parse(a.disk.get(retry));
    assert.equal(attempts,i+1);
    assert.equal(due-a.clock.ms,minutes*60000);
    assert.equal(a.disk.get(legacy+id(101)),String(time));
    a.clock.ms=due;
    if(i===4)a.setAccept(true);
    a.visible(); await drain();
  }
  assert.equal(a.disk.has(legacy+id(101)),false);
  assert.deepEqual(JSON.parse(a.disk.get(retry)),{attempts:0,due:a.clock.ms+60000});
}
for (const hint of ['600', new Date(time+600000).toUTCString()]) {
  const a = tab({accept:async()=>({ok:false,status:429,headers:{get:()=>hint}})});
  a.context.Math.random = () => .5;
  a.record(id(102)); a.hide(); await drain();
  const {due} = JSON.parse(a.disk.get(retry));
  assert.equal(due-time,630000,'spread even when the server asks for ten minutes');
  a.setAccept(true);
  a.clock.ms=due-1; a.visible(); await drain();
  assert.equal(a.calls.length,1);
  a.clock.ms++; a.visible(); await drain();
  assert.equal(a.disk.has(legacy+id(102)),false);
}
console.log('busy single/list retries spread across polling ticks, survive reload, honor the server and reset on success');
