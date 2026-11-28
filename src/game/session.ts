import {applyAction,viewFor,type GameState} from './engine.mjs';
import {delay,type GameTransport,type Options,type Wire,type WireHandlers} from '../adapters/types';
// Shared host-authoritative protocol. Wires never inspect game commands.
// Cooperative/trusted peers only; not Byzantine fault tolerant.
interface Snapshot {term:number; revision:number; state:GameState; receipts:string[]}
interface Pending {id:string; action:string; extra:Record<string,unknown>; expected?:number; expectedRound?:number; expectedPhase?:string; expectedVote?:number; resolve:()=>void; reject:(e:Error)=>void; expires:number; next:number}

async function digest(token:string){const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token));return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("");}
const majority=(n:number)=>Math.floor(n/2)+1;
const version=(s:Snapshot|null)=>s?.revision??-1;
const isSnapshot=(s:any):s is Snapshot=>!!s&&Number.isSafeInteger(s.term)&&Number.isSafeInteger(s.revision)&&Array.isArray(s.state?.players)&&Array.isArray(s.receipts);
export function peerSession(o:Options,makeWire:(h:WireHandlers)=>Wire, timing={heartbeat:1500,timeout:8000,tick:1000,requestTimeout:45000,retry:1200,proposalTimeout:6500,proposalRetry:350,jitter:2500}):GameTransport {
  const {heartbeat:HEARTBEAT,timeout:TIMEOUT,requestTimeout:REQUEST_TIMEOUT}=timing;
  const key=`chameleon-v2:${o.mode}:${o.roomId}:${o.playerId}`;
  let committed:Snapshot|null=null, accepted:Snapshot|null=null, term=0, votedFor:string|null=null;
  try {const stored=JSON.parse(localStorage.getItem(key)||'null');if(stored?.committed&&isSnapshot(stored.committed)&&stored.committed.state.roomId===o.roomId){committed=stored.committed;accepted=isSnapshot(stored.accepted)?stored.accepted:committed;term=Math.max(stored.term||0,(accepted??committed)!.term);votedFor=stored.votedFor||null;}}catch{/* corrupt or unavailable storage */}
  let stopped=false, started=false, timer:ReturnType<typeof setInterval>|undefined, leader:string|null=null,lastLeader=Date.now(),lastBeat=0, electionAt=0, candidate=false, hash='', processing=false, joinPending=false, joined=false;
  const known=new Map<string,{id:string;seen:number}>(), votes=new Set<string>(), pending=new Map<string,Pending>();
  let proposal:{snapshot:Snapshot;acks:Set<string>;eligible:Set<string>}|null=null;
  let wire:Wire;let lastView="";let removed=false;
  function persist(){try{localStorage.setItem(key,JSON.stringify({term,votedFor,committed,accepted}));return true;}catch(e){o.onError(new Error('Unable to persist a recovery backup: '+String(e)));return false;}}
  function members(s=committed){return new Set(s?.state.players.map(p=>p.id)||[]);}
  function endpoint(player:string){return wire.peers().find(p=>known.get(p)?.id===player&&Date.now()-(known.get(p)?.seen||0)<TIMEOUT*2);}
  function send(peer:string,m:object){try{wire.send(peer,{...m,term,from:o.playerId});}catch{/* next heartbeat retries */}}
  function broadcast(m:object,onlyMembers=false){for(const peer of wire.peers()){const id=known.get(peer)?.id;if(!onlyMembers||(id&&members().has(id)))send(peer,m);}}
  function toPlayer(id:string,m:object){const peer=endpoint(id);if(peer)send(peer,m);}
  function update(){if(stopped||!committed)return;const result=viewFor(committed.state,o.playerId);joined=result.ok;if(result.ok){result.me.isHost=leader===o.playerId&&result.me.isHost;for(const p of result.game.players)p.connected=p.id===o.playerId||!!endpoint(p.id);const serialized=JSON.stringify(result);if(serialized!==lastView){lastView=serialized;o.onState(result);}}else if(committed.state.kickedIds.includes(o.playerId)){removed=true;o.onState({ok:false,error:'You were removed from this game.',removed:true});}}
  function resetElection(){electionAt=Date.now()+TIMEOUT+Math.random()*timing.jitter;}
  function advance(t:number){if(t<=term)return;term=t;votedFor=null;candidate=false;leader=null;proposal=null;persist();resetElection();}
  function activeCount(){return [...members()].filter(id=>id===o.playerId||!!endpoint(id)).length;}
  function hasQuorum(){return !!committed&&activeCount()>=majority(members().size);}
  function withHost(s:Snapshot,id:string):Snapshot {const state=JSON.parse(JSON.stringify(s.state)) as GameState;for(const p of state.players)p.isHost=p.id===id;return {...s,term,state};}
  function becomeLeader(){if(!committed||!accepted)return;candidate=false;leader=o.playerId;lastLeader=Date.now(); // recover the newest accepted snapshot, including a possible in-flight action
    // A recovered action may have reached replicas before its original caller received an ACK.
    committed=withHost(accepted,o.playerId);accepted=committed;persist();update();beat();o.onStatus('Connected · you are the host');}
  function election(){if(!committed||!accepted||!members().has(o.playerId)||!hasQuorum())return;advance(term+1);candidate=true;votedFor=o.playerId;votes.clear();votes.add(o.playerId);if(!persist()){candidate=false;return;}resetElection();broadcast({kind:'elect',revision:accepted.revision,logTerm:accepted.term},true);if(votes.size>=majority(members().size))becomeLeader();}
  function beat(){if(!committed||leader!==o.playerId)return;lastBeat=Date.now();broadcast({kind:'heartbeat',revision:committed.revision});broadcast({kind:'snapshot',snapshot:committed},true);}
  function complete(id:string,error?:string){const p=pending.get(id);if(!p)return;pending.delete(id);if(error)p.reject(new Error(error));else p.resolve();}
  function reply(peer:string|null,id:string,error?:string){if(peer)send(peer,{kind:'result',id,error});else complete(id,error);}
  async function command(peer:string|null,m:any){if(stopped||leader!==o.playerId||!committed||!hasQuorum())return;
    if(typeof m.id!=='string'||typeof m.action!=='string'||typeof m.token!=='string'||m.id.length>200)return;
    const credential=await digest(m.token);if(stopped||leader!==o.playerId||!committed||!hasQuorum())return;
    const id=m.from, owner=committed.state.players.find(p=>p.id===id);if(peer&&known.get(peer)?.id!==id)return;
    if(!['join','updateSettings','kick','startRound','openVoting','vote','guess','skipPlayer','reveal','newRound','restart'].includes(m.action)){reply(peer,m.id,'Unknown action');return;}
    if(m.action!=='join'&&(!owner||owner.token!==credential)){reply(peer,m.id,'Invalid player');return;}
    if(m.action==='join'&&owner&&owner.token!==credential){reply(peer,m.id,'Player identity mismatch');return;}
    if(committed.receipts.includes(m.id)){if(peer&&owner)send(peer,{kind:'snapshot',snapshot:committed});reply(peer,m.id);return;}
    if(m.action==='join'&&owner&&owner.name===m.extra?.name){if(peer)send(peer,{kind:'snapshot',snapshot:committed});reply(peer,m.id);return;}
    if(processing)return; // retry retains the same command ID
    if(m.action!=='join'&&( ['vote','guess'].includes(m.action) ? (m.expectedRound!==committed.state.round||m.expectedPhase!==committed.state.phase||m.expectedVote!==committed.state.voteNumber) : m.expected!==committed.revision )){reply(peer,m.id,'Game changed; refresh and try again.');return;}
    if(m.action==='join'&&!owner&&committed.state.players.length>=12){reply(peer,m.id,'Room is full (12 players).');return;}
    processing=true;const originalTerm=term;let next:GameState;
    try {next=applyAction(committed.state,{...m.extra,action:m.action,room:o.roomId,token:credential,...(m.action==='join'?{playerId:id}:{})});}catch(e){processing=false;reply(peer,m.id,e instanceof Error?e.message:String(e));return;}
    const snapshot:Snapshot={term,revision:committed.revision+1,state:next,receipts:[...committed.receipts,m.id].slice(-128)};
    const eligible=members();const p={snapshot,acks:new Set([o.playerId]),eligible};proposal=p;accepted=snapshot;if(!persist()){proposal=null;processing=false;reply(peer,m.id,'Local backup failed');return;}
    // Retry a single proposal until a majority of the old AND new membership has a copy.
    // New member joins are not acknowledged before the joining browser gets its own backup.
    const newMembers=members(snapshot), end=Date.now()+timing.proposalTimeout;
    const ready=()=>[...p.acks].filter(x=>eligible.has(x)).length>=majority(eligible.size)&&[...p.acks].filter(x=>newMembers.has(x)).length>=majority(newMembers.size)&&[...newMembers].filter(x=>!eligible.has(x)).every(x=>p.acks.has(x));
    while(!stopped&&term===originalTerm&&leader===o.playerId&&proposal===p&&!ready()&&Date.now()<end){for(const target of wire.peers()){const who=known.get(target)?.id;if(who&&(eligible.has(who)||newMembers.has(who)))send(target,{kind:'proposal',snapshot});}await delay(timing.proposalRetry);}
    if(!stopped&&term===originalTerm&&leader===o.playerId&&proposal===p&&ready()){committed=snapshot;accepted=snapshot;persist();update();beat();for(const removed of eligible)if(!newMembers.has(removed))toPlayer(removed,{kind:'removed'});if(peer&&newMembers.has(id))send(peer,{kind:'snapshot',snapshot:committed});reply(peer,m.id);}
    else if(term===originalTerm&&leader===o.playerId){ // keep accepted state for recovery; do not overwrite an uncertain proposal
      leader=null;candidate=false;lastLeader=0;resetElection();o.onStatus('Replication interrupted · recovering host');}
    if(proposal===p)proposal=null;processing=false;
  }
  function receive(peer:string,raw:unknown){if(stopped||removed||!raw||typeof raw!=='object')return;const m=raw as any;if(typeof m.from!=='string'||m.from===o.playerId||!Number.isSafeInteger(m.term)||m.term<0)return;
    if(m.kind==='hello'){const existing=known.get(peer);if(existing&&existing.id!==m.from)return;known.set(peer,{id:m.from,seen:Date.now()});if(!existing)send(peer,{kind:'hello'});if(leader===o.playerId)send(peer,{kind:'heartbeat',revision:version(committed)});return;}
    if(known.get(peer)?.id!==m.from)return;known.set(peer,{id:m.from,seen:Date.now()});
    // A newcomer has no state and cannot participate in elections until admitted.
    const member=members().has(m.from);if(m.term>term&&(member||!committed))advance(m.term);if(m.term!==term)return;
    if(m.kind==='heartbeat'){if(committed&&!member)return;if(leader&&leader!==m.from&&votedFor!==m.from)return;leader=m.from;candidate=false;lastLeader=Date.now();resetElection();if(!joined)ensureJoin();return;}
    if(m.kind==='elect'&&committed&&accepted&&member){if(leader&&Date.now()-lastLeader<TIMEOUT)return;if((votedFor===null||votedFor===m.from)&&Number.isSafeInteger(m.revision)&&Number.isSafeInteger(m.logTerm)&&(m.logTerm>accepted.term||(m.logTerm===accepted.term&&m.revision>=accepted.revision))){votedFor=m.from;if(!persist())return;resetElection();send(peer,{kind:'electionVote'});}return;}
    if(m.kind==='electionVote'&&member&&candidate){votes.add(m.from);if(votes.size>=majority(members().size))becomeLeader();return;}
    if(m.kind==='command'){void command(peer,m);return;}
    if(m.kind==='removed'&&m.from===leader){removed=true;joined=false;committed=null;accepted=null;persist();o.onState({ok:false,error:'You were removed from this game.',removed:true});return;}
    if(m.kind==='ack'&&proposal&&m.revision===proposal.snapshot.revision){proposal.acks.add(m.from);return;}
    if((m.kind==='snapshot'||m.kind==='proposal')&&m.from===leader&&isSnapshot(m.snapshot)&&m.snapshot.term===term&&m.snapshot.state.roomId===o.roomId){const s=m.snapshot as Snapshot;const own=s.state.players.find(p=>p.id===o.playerId);const prior=committed?.state.players.find(p=>p.id===o.playerId);if((!own||own.token!==hash)&&!(prior?.token===hash&&s.state.kickedIds.includes(o.playerId)))return;
      if(s.revision<version(committed))return;
      if(m.kind==='proposal'){if(s.revision>=version(accepted)||s.term>(accepted?.term??-1)){accepted=s;if(persist())send(peer,{kind:'ack',revision:s.revision});}return;}
      committed=s;if(version(accepted)<=s.revision||s.term>(accepted?.term??-1))accepted=s;persist();update();for(const p of pending.values())if(s.receipts.includes(p.id))complete(p.id);return;}
    if(m.kind==='result'&&m.from===leader){if(m.error||pending.get(m.id)?.action==='join'||committed?.receipts.includes(m.id))complete(m.id,m.error);}
  }
  function request(action:string,extra:Record<string,unknown>={}):Promise<void>{return new Promise((resolve,reject)=>{const id=crypto.randomUUID();pending.set(id,{id,action,extra,expected:version(committed),expectedRound:committed?.state.round,expectedPhase:committed?.state.phase,expectedVote:committed?.state.voteNumber as number|undefined,resolve,reject,expires:Date.now()+REQUEST_TIMEOUT,next:0});flush();});}
  function ensureJoin(){if(removed||joined||joinPending||!hash||!leader)return;joinPending=true;void request('join',{name:o.name}).catch(e=>{if(!stopped)o.onError(e);}).finally(()=>{joinPending=false;});}
  function flush(){if(!hash)return;for(const p of pending.values()){const now=Date.now();if(now>p.expires){complete(p.id,'No confirmation received. Refresh before retrying.');continue;}if(!leader||p.next>now)continue;p.next=now+timing.retry;const m={kind:'command',from:o.playerId,term,id:p.id,action:p.action,extra:p.extra,expected:p.expected,expectedRound:p.expectedRound,expectedPhase:p.expectedPhase,expectedVote:p.expectedVote,token:o.token};if(leader===o.playerId)void command(null,m);else toPlayer(leader,m);}}
  function tick(){if(stopped||removed)return;const now=Date.now();broadcast({kind:'hello'});if(leader===o.playerId){if(now-lastBeat>=HEARTBEAT)beat();o.onStatus(hasQuorum()?'Connected · you are the host':'Paused · waiting for player majority');}else if(committed&&now>=electionAt&&(leader===null||now-lastLeader>TIMEOUT)){leader=null;election();resetElection();o.onStatus('Recovering host · waiting for majority');}else if(leader&&now-lastLeader<=TIMEOUT)o.onStatus('Connected · peer-to-peer');else o.onStatus('Looking for host / reconnecting');if(!joined)ensureJoin();update();flush();}
  wire=makeWire({message:receive,open(peer){send(peer,{kind:'hello'});},close(peer){known.delete(peer);update();},status(text){if(!stopped)o.onStatus(text);}});
  return {start(){if(started)return;started=true;void(async()=>{try{hash=await digest(o.token);if(stopped)return;
    if(committed&&!committed.state.players.some(p=>p.id===o.playerId&&p.token===hash)){committed=null;accepted=null;term=0;votedFor=null;}
    if(o.creating&&!committed){const state=applyAction(null,{action:'create',room:o.roomId,token:hash,playerId:o.playerId,name:o.name,settings:o.settings});term=1;votedFor=o.playerId;committed={term,revision:0,state,receipts:[]};accepted=committed;leader=o.playerId;persist();}
    resetElection();wire.start();update();timer=setInterval(tick,timing.tick);tick();}catch(e){o.onError(e);}})();},stop(){stopped=true;clearInterval(timer);wire.stop();for(const p of pending.values())p.reject(new Error('Disconnected'));pending.clear();},async refresh(){tick();update();},sendAction:request};
}
