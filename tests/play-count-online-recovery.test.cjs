const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const source = fs.readFileSync(process.env.ROOM_SOURCE || __dirname + '/../src/ui/online-room.js','utf8');
const KEY = 'liquid-reversi-seat-v1';
const board = {ruleMode:'standard',boardSize:6,moveIndex:0,hash:'fixture'};
const noop = () => {};
const storage = (map = new Map()) => ({getItem:k=>map.get(k) ?? null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)});
let nextId=0;
function page({snapshot,sharedStorage}={}) {
  const nodes=new Map(), sockets=[], records=[];
  const sessionStorage=storage(new Map(snapshot ? [[KEY,snapshot]] : []));
  class FixtureSocket {
    static OPEN=1; static CLOSING=2;
    constructor(url) { this.url=url; this.readyState=1; sockets.push(this); }
    send() {} close() { this.readyState=3; }
  }
  const ctx = vm.createContext({
    window:{addEventListener:noop,OthellolCore:{exportState:()=>board}}, document:{
      addEventListener:noop,getElementById(id) {
        if(!nodes.has(id)) nodes.set(id,{classList:{contains:()=>false,add:noop,remove:noop,toggle:noop},addEventListener:noop});
        return nodes.get(id);
      }
    },
    URL, Date, crypto:{getRandomValues:v=>v,randomUUID:()=>('00000000-0000-4000-8000-'+String(++nextId).padStart(12,'0'))},
    localStorage:sharedStorage ?? storage(),sessionStorage,WebSocket:FixtureSocket,location:new URL('http://localhost/'),
    clearTimeout:noop,clearInterval:noop,setInterval:noop,setTimeout:noop,performance:{now:()=>0},
    createPeerLink:()=>({setRoom:noop}), BoardRules:{validateRoomBoard:()=>true},
    OnlineClock:{show:noop}, GameUI:{updateHud:noop,updateCanvasInteractivity:noop,refreshHomeSelections:noop},
    Match:{startGame:noop,returnToHome:noop}, STATE:{ONLINE_WAIT:'waiting',PLAYING:'playing',GAMEOVER:'gameover',ANIMATING:'animating'},
    LiquidAudio:{ensureAudio:noop,stopResultAudio:noop}, BoardView:{init:()=>true},
    Results:{closeBoardReview:noop,showResultModal:noop}, ResultsShare:{clear:noop}, HomeFluid:{setVisible:noop},
    Language:{t:k=>k}, session:{boardSize:6,canonicalMoveLog:[]}, LabPlayCount:{record:id=>records.push(id)}
  });
  const room=vm.runInContext(source+'\nOnlineRoom',ctx);
  room.bind();
  return {room,nodes,records,snapshot:()=>sessionStorage.getItem(KEY),
    state(phase,round,role='host'){sockets.at(-1).onmessage({data:JSON.stringify({phase,round,role,code:'1234',board,winner:null})});}};
}
test('wait, initial match, reconnect, repeat snapshot, and reload preserve one host receipt',()=>{
 const host=page(); host.nodes.get('onlinePickBlackBtn').onclick(); host.state('waiting','round-1');
 assert.equal(host.records.length,0);
 const saved=host.snapshot(), id=JSON.parse(saved).pendingPlayId;
 const reopened=page({snapshot:saved}); reopened.room.restore(); reopened.state('reconnecting','round-1');
 reopened.state('playing','round-1'); reopened.state('finished','round-1');
 assert.deepEqual(reopened.records,[id]);
 const resumed=page({snapshot:reopened.snapshot()}); resumed.room.restore(); resumed.state('finished','round-1');
 assert.deepEqual(resumed.records,[]);
});
test('guest does not add another receipt for the same round',()=>{
 const guest=page(); guest.nodes.get('roomIdInput').value='1234'; guest.nodes.get('joinRoomBtn').onclick();
 guest.state('playing','round-1','guest'); guest.state('reconnecting','round-1','guest');
 assert.deepEqual(guest.records,[]);
});
test('two tabs restored from the previous round must not mint different IDs for the same new match',()=>{
 const sharedStorage=storage();
 const host=page({sharedStorage}); host.nodes.get('onlinePickBlackBtn').onclick(); host.state('waiting','round-1');
 host.state('playing','round-1'); host.state('finished','round-1');
 const prior=host.snapshot(), a=page({snapshot:prior,sharedStorage}), b=page({snapshot:prior,sharedStorage});
 a.room.restore(); b.room.restore();
 a.state('waiting','round-2'); a.state('playing','round-2');
 b.state('playing','round-2');
 assert.equal(new Set([...a.records,...b.records]).size,1);
});
test('recover the already chosen ID if a second tab sees the new round while the first was still waiting',()=>{
 const sharedStorage=storage();
 const host=page({sharedStorage}); host.nodes.get('onlinePickBlackBtn').onclick();
 host.state('waiting','round-1'); host.state('playing','round-1'); host.state('finished','round-1');
 const prior=host.snapshot();
 const a=page({snapshot:prior,sharedStorage}); a.room.restore(); a.state('waiting','round-2');
 const pending=JSON.parse(a.snapshot()).pendingPlayId;
 const b=page({snapshot:prior,sharedStorage}); b.room.restore(); b.state('playing','round-2');
 assert.deepEqual(a.records,[]);
 assert.deepEqual(b.records,[pending]);
});
test('a same-round record for a different seat cannot cancel a host receipt',()=>{
 const sharedStorage=storage();
 const host=page({sharedStorage}); host.nodes.get('onlinePickBlackBtn').onclick();
 host.state('waiting','round-1'); host.state('playing','round-1'); host.state('finished','round-1');
 const prior=host.snapshot();
 sharedStorage.setItem(KEY+'-recent',JSON.stringify({key:'seat-'+'f'.repeat(32),code:'1234',role:'host',round:'round-2',expires:Date.now()+60000}));
 const a=page({snapshot:prior,sharedStorage}); a.room.restore(); a.state('playing','round-2');
 assert.equal(a.records.length,1);
});

const REFEREE_REMATCH = '12f8e843-8edc-4d43-bb80-2a8df39df209';
for(const variant of ['newest room overwrites the navigation hint','the navigation hint cannot be written']){
  test('old host tabs share the referee rematch ID when '+variant,()=>{
    const map=new Map(), shared=storage(map);
    const host=page({sharedStorage:shared});host.nodes.get('onlinePickBlackBtn').onclick();
    host.state('waiting','round-1');host.state('playing','round-1');host.state('finished','round-1');
    const previous=host.snapshot();
    assert.equal(host.records.length,1);
    const a=page({snapshot:previous,sharedStorage:shared});
    const b=page({snapshot:previous,sharedStorage:shared});
    a.room.restore();b.room.restore();
    if(variant.includes('cannot')){
      const set=shared.setItem;
      shared.setItem=(key,value)=>{
        if(key===KEY+'-recent')throw Error('fixture denies only shared navigation writes');
        set(key,value);
      };
    }
    a.state('waiting',REFEREE_REMATCH);
    assert.deepEqual(a.records,[]);
    a.state('playing',REFEREE_REMATCH);
    if(variant.includes('overwrites'))shared.setItem(KEY+'-recent',JSON.stringify({
      key:'seat-'+'f'.repeat(32),code:'5678',role:'host',round:REFEREE_REMATCH,expires:Date.now()+60_000,
    }));
    b.state('playing',REFEREE_REMATCH);
    a.state('reconnecting',REFEREE_REMATCH);
    b.state('finished',REFEREE_REMATCH);
    assert.deepEqual(a.records,[REFEREE_REMATCH]);
    assert.deepEqual(b.records,[REFEREE_REMATCH]);
    assert.deepEqual([...new Set([...host.records,...a.records,...b.records])],[host.records[0],REFEREE_REMATCH]);
  });
}
test('an exact-round receipt already selected by an older host is retained',()=>{
  const sharedStorage=storage(),h=page({sharedStorage});
  h.nodes.get('onlinePickBlackBtn').onclick();h.state('waiting','round-1');h.state('playing','round-1');h.state('finished','round-1');
  const old=JSON.parse(h.snapshot()), previous='00000000-0000-4000-8000-000000000099';
  sharedStorage.setItem(KEY+'-recent',JSON.stringify({...old,round:REFEREE_REMATCH,pendingPlayId:previous,expires:Date.now()+60_000}));
  const next=page({snapshot:h.snapshot(),sharedStorage});next.room.restore();next.state('playing',REFEREE_REMATCH);
  assert.deepEqual(next.records,[previous]);
});
