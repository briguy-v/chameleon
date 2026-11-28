import {test} from 'node:test';import assert from 'node:assert/strict';import {pathToFileURL} from 'node:url';import {join} from 'node:path';
const load=p=>import(pathToFileURL(join(process.env.FLOW_DIR,p)).href);
const {peerjsWire}=await load('adapters/peerjs.js');const {trysteroWire}=await load('adapters/trystero.js');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));async function until(fn,ms=12000){const end=Date.now()+ms;while(!fn()&&Date.now()<end)await sleep(20);assert.ok(fn(),'Timed out');}
for(const mode of ['peerjs','trystero'])test(`${mode}: actual wire adapter with fake external APIs`,async t=>{
 const oldLocation=globalThis.location;globalThis.location={hostname:'test.local'};
 const make=h=>mode==='peerjs'?peerjsWire('WIRE',h):trysteroWire('WIRE',h);
 function endpoint(){const messages=[],opens=[],closes=[];const wire=make({message:(peer,data)=>messages.push({peer,data}),open:p=>opens.push(p),close:p=>closes.push(p),status:()=>{}});wire.start();return {wire,messages,opens,closes};}
 let a=endpoint(),b;try{b=endpoint();await until(()=>a.wire.peers().length===1&&b.wire.peers().length===1);t.diagnostic('Discovery and bidirectional peer connection');
  const payload={type:'snapshot',text:'🦎'.repeat(12000),n:17};a.wire.send(a.wire.peers()[0],payload);b.wire.send(b.wire.peers()[0],{type:'hello'});await until(()=>a.messages.length===1&&b.messages.length===1);assert.deepEqual(b.messages[0].data,payload);assert.deepEqual(a.messages[0].data,{type:'hello'});t.diagnostic('Bidirectional messages and large snapshot integrity');
  b.wire.stop();await until(()=>a.wire.peers().length===0);assert.ok(a.closes.length);b=endpoint();await until(()=>a.wire.peers().length===1&&b.wire.peers().length===1);a.wire.send(a.wire.peers()[0],{type:'resumed'});await until(()=>b.messages.length===1);assert.deepEqual(b.messages[0].data,{type:'resumed'});t.diagnostic('Disconnect, peer rediscovery and resumed message delivery');
 }finally{a.wire.stop();b?.wire.stop();globalThis.location=oldLocation;}
});
