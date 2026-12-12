// Offline comparison. Run from the repo root with Node 24. No network or real clocks.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';

const path = 'src/game/play-count.js';
const base = '8f1b581561937ef41a55857a8f7936aa2dc41d23';
const variants = [['candidate', readFileSync(path,'utf8')]];
if (process.argv.includes('--compare')) {
  variants.unshift(['published',execFileSync('git',['show',base+':'+path],{encoding:'utf8'})]);
}

const minute = 60000, tick = 10000;
const prefix = 'liquid-reversi:pending-start:';
const retry = 'liquid-reversi:pending-start-retry:v2';
const uuid = n => '00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const fake = {location:{origin:'https://chameleonjp-lab.github.io'},addEventListener(){},dispatchEvent(){}};

async function simulate(label,source,devices,starts) {
  // Expose the existing poll callback without changing how it chooses a request.
  assert.ok(source.includes('return {record,recordLocal};'));
  const make = new Function('window','globalThis','location','document','navigator','localStorage',
    'Date','Math','fetch','setTimeout','clearTimeout',
    source.replace('return {record,recordLocal};','return {record,drainLegacy};')+'\nreturn LabPlayCount;');
  let now=0, seed=103, posts=0, requestBytes=0, replyBytes=0;
  const math=Object.create(Math);
  math.random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/2**32);
  class Clock extends Date {static now(){return now;}}
  const wanted=new Set(), accepted=new Set(), recent=[];
  let failure;
  // Model the shared SQL admission rule: already counted IDs succeed, new ones
  // occupy one slot for the entire inclusive trailing minute.
  async function receive(url,init) {
    try {
      const body=JSON.parse(init.body), list=Array.isArray(body.p_play_ids);
      const ids=list?body.p_play_ids:[body.p_play_id];
      assert.equal(init.method,'POST');
      assert.equal(body.p_game_slug,'liquid_reversi');
      assert.ok(url.endsWith(list?'/lab_record_play_start_list_v1':'/lab_record_play_start_v1'));
      assert.ok(ids.length>=1 && ids.length<=16 && ids.every(id=>wanted.has(id)));
      while(recent.length && recent[0]<now-minute) recent.shift();
      const ok=ids.filter(id=>{
        if(accepted.has(id))return true;
        if(recent.length>=120)return false;
        recent.push(now); accepted.add(id); return true;
      });
      const reply=list?ok:ok.length>0;
      posts++;
      requestBytes+=Buffer.byteLength(init.body);
      replyBytes+=Buffer.byteLength(JSON.stringify(reply));
      return {ok:true,status:200,json:async()=>reply};
    } catch(error) {
      // The sender catches network errors, so surface fixture failures outside it.
      failure=error; throw error;
    }
  }
  const queue=new Map();
  function schedule(at,client) {
    if(!queue.has(at)) queue.set(at,[]);
    queue.get(at).push(client);
  }
  for(let i=0;i<devices;i++){
    const disk=new Map();
    const store={get length(){return disk.size;},key:k=>[...disk.keys()][k]??null,
      getItem:k=>disk.get(k)??null,setItem:(k,v)=>disk.set(k,v),removeItem:k=>disk.delete(k)};
    const sender=make(fake,fake,fake.location,fake,{onLine:true},store,Clock,math,receive,()=>1,()=>{});
    for(let j=1;j<=starts;j++){
      const id=uuid(i*starts+j);
      wanted.add(id); sender.record(id);
      assert.ok(disk.has(prefix+id));
    }
    schedule(minute,{i,sender,disk});
  }
  let hour;
  // Skip only ticks before the persisted deadline. Keep the same device order
  // on tied ticks as the lab's SQL benchmark.
  for(now=minute;queue.size;now+=tick){
    assert.ok(now<24*60*minute,'still pending at 24 hours');
    const due=queue.get(now)??[];
    queue.delete(now);
    for(const client of due.sort((a,b)=>a.i-b.i)) {
      await client.sender.drainLegacy(false);
      if(failure) throw failure;
      if([...client.disk.keys()].some(key=>key.startsWith(prefix))){
        const next=JSON.parse(client.disk.get(retry)).due;
        assert.ok(next>now);
        schedule(Math.ceil(next/tick)*tick,client);
      }
    }
    if(now===minute) assert.equal(accepted.size,Math.min(120,wanted.size));
    if(now===60*minute) hour={posts,confirmed:accepted.size,replyBytes};
  }
  assert.deepEqual(accepted,wanted);
  return {label,devices,starts,posts,requestBytes,replyBytes,confirmed:accepted.size,finalSecond:(now-tick)/1000,hour};
}

for(const [devices,starts] of [[15,8],[121,1],[120,8],[1000,1],[10000,1]]){
  for(const [label,source] of variants)console.log(JSON.stringify(await simulate(label,source,devices,starts)));
}
