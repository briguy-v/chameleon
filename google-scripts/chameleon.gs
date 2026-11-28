// GENERATED: node scripts/build-google.mjs. Paste this entire file into Code.gs.
// Shared, transport-independent game rules. Generated into the Apps Script backend.
const NONE = '__NONE__';
const MAX_PLAYERS = 12;
const MAX_BALLOTS = 20;
const MIN_PLAYERS = 1; // preserve the supplied backend's solo debugging mode
const own = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
const clone = value => JSON.parse(JSON.stringify(value));
const DEFAULT_SETTINGS = {topic:'Animals',chameleonCount:1,chameleonCountMin:1,chameleonCountMax:1,allowZeroChameleons:false,chameleonVotesCount:true,scoring:{correctVote:1,chameleonEscapes:2,chameleonSurvivesVote:1,chameleonGuessesWord:1,playersWhenChameleonGuesses:-1,abstain:0,noneCorrect:3,noneIncorrect:-2}};
function check(ok,message){if(!ok)throw new Error(message);}
function roomId(value){const r=String(value||'').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,12);check(r,'Invalid room');return r;}
function id(value){const s=String(value||'');check(/^[a-zA-Z0-9_-]{1,100}$/.test(s)&&!['__proto__','constructor','prototype',NONE].includes(s),'Invalid player ID');return s;}
function token(value){const s=String(value||'');check(s.length>0&&s.length<=200,'Invalid token');return s;}
function name(value){const s=String(value||'').trim().slice(0,30);check(s,'Invalid name');return s;}
function int(v,fallback){return Number.isFinite(Number(v))?Math.max(1,Math.min(MAX_PLAYERS-1,Math.floor(Number(v)))):fallback;}
function settings(base,patch={}){
 const s=clone(base);if(typeof patch.topic==='string')s.topic=patch.topic.trim().slice(0,50)||s.topic;
 if(patch.chameleonCount!==undefined&&patch.chameleonCountMin===undefined&&patch.chameleonCountMax===undefined)s.chameleonCountMin=s.chameleonCountMax=int(patch.chameleonCount,1);
 if(patch.chameleonCountMin!==undefined){s.chameleonCountMin=int(patch.chameleonCountMin,s.chameleonCountMin);s.chameleonCountMax=Math.max(s.chameleonCountMax,s.chameleonCountMin);}
 if(patch.chameleonCountMax!==undefined){s.chameleonCountMax=int(patch.chameleonCountMax,s.chameleonCountMax);s.chameleonCountMin=Math.min(s.chameleonCountMin,s.chameleonCountMax);}
 s.chameleonCount=s.chameleonCountMin;
 for(const k of ['allowZeroChameleons','chameleonVotesCount'])if(typeof patch[k]==='boolean')s[k]=patch[k];
 for(const k of Object.keys(s.scoring))if(patch.scoring&&own(patch.scoring,k)&&Number.isFinite(Number(patch.scoring[k])))s.scoring[k]=Math.max(-100,Math.min(100,Number(patch.scoring[k])));
 return s;
}
function reset(g){Object.assign(g,{phase:'lobby',roundOptions:[],secretWord:null,chameleonIds:[],firstCluePlayerId:null,votes:{},guesses:{},skippedVoterIds:[],skippedGuessIds:[],reveal:null,voteNumber:1,voteHistory:[],voteResult:null,eliminatedPlayerIds:[],caughtChameleonIds:[],roundScores:{}});}
function migrate(g) {
  g.settings = settings(DEFAULT_SETTINGS, g.settings || {});

  if (g.voteNumber == null) g.voteNumber = 1;
  if (g.skippedVoterIds == null) g.skippedVoterIds = [];
  if (g.skippedGuessIds == null) g.skippedGuessIds = [];
  if (g.voteHistory == null) g.voteHistory = [];
  if (g.voteResult == null) g.voteResult = null;
  if (g.eliminatedPlayerIds == null) g.eliminatedPlayerIds = [];
  if (g.caughtChameleonIds == null) g.caughtChameleonIds = [];

  if (g.roundScores == null) {
    g.roundScores = Object.fromEntries(
      g.players.map(p => [p.id, 0])
    );
  }

  return g;
}
function active(g,p){return !g.eliminatedPlayerIds.includes(p.id);}
function chameleon(g,p){return g.chameleonIds.includes(p.id);}
function voter(g,p){return active(g,p)&&(g.settings.chameleonVotesCount||!chameleon(g,p));}
function guesser(g,p){return active(g,p)&&chameleon(g,p)&&g.voteNumber===1;}
function allVotes(g){return g.players.every(p=>(!voter(g,p)||own(g.votes,p.id)||g.skippedVoterIds.includes(p.id))&&(!guesser(g,p)||own(g.guesses,p.id)||g.skippedGuessIds.includes(p.id)));}
function shuffle(a){a=[...a];for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;}
function score(g,pid,value){g.roundScores[pid]=(g.roundScores[pid]||0)+value;}
function finish(g){const s=g.settings.scoring;for(const pid of g.chameleonIds)if(!g.caughtChameleonIds.includes(pid))score(g,pid,s.chameleonEscapes);
 const correctGuessers=g.caughtChameleonIds.filter(pid=>g.guesses[pid]===g.secretWord);
 for(const pid of correctGuessers){score(g,pid,s.chameleonGuessesWord);for(const p of g.players)if(!chameleon(g,p))score(g,p.id,s.playersWhenChameleonGuesses);}
 for(const p of g.players)p.score+=g.roundScores[p.id]||0;
 g.phase='revealed';g.reveal={word:g.secretWord,chameleonIds:[...g.chameleonIds],caughtChameleonIds:[...g.caughtChameleonIds],votes:{...g.votes},voteHistory:clone(g.voteHistory),wordGuesses:{...g.guesses},correctGuessers,roundScores:{...g.roundScores}};
}
function resolveBallot(g){check(allVotes(g),'Waiting for all votes and first-ballot guesses');const countedVotes=Object.fromEntries(g.players.filter(p=>voter(g,p)&&own(g.votes,p.id)).map(p=>[p.id,g.votes[p.id]]));const counts={};for(const v of Object.values(countedVotes))counts[v]=(counts[v]||0)+1;const high=Math.max(0,...Object.values(counts));const leaders=Object.keys(counts).filter(k=>counts[k]===high);const tied=leaders.length>1;const selected=!tied&&leaders[0]&&leaders[0]!==NONE?leaders[0]:null;const selectedWasChameleon=!!selected&&g.chameleonIds.includes(selected);
 const s=g.settings.scoring;
 // Tied ballots are recorded but do not award points or eliminate anyone.
 if(!tied){for(const [pid,choice] of Object.entries(countedVotes)){if(choice===NONE)score(g,pid,g.settings.allowZeroChameleons?(g.chameleonIds.length===0?s.noneCorrect:s.noneIncorrect):s.abstain);else if(g.chameleonIds.includes(choice))score(g,pid,s.correctVote);}
 if(selected){g.eliminatedPlayerIds.push(selected);if(selectedWasChameleon)g.caughtChameleonIds.push(selected);}}
 const remaining=g.players.filter(p=>active(g,p));const anotherChameleonExists=remaining.some(p=>chameleon(g,p));
 // A decisive no-one ballot ends the round. Otherwise continue until all Chameleons are caught or no meaningful ballot remains. A tie retries, even in zero-Chameleon rounds.
 const moreVotesRequired=g.voteNumber<MAX_BALLOTS&&(tied||(!!selected&&anotherChameleonExists&&remaining.length>1&&remaining.some(p=>voter(g,p))));
 if(!tied&&moreVotesRequired)for(const p of remaining)if(chameleon(g,p))score(g,p.id,s.chameleonSurvivesVote);
 const result={voteNumber:g.voteNumber,votes:{...g.votes},countedVotes,tied,tiedChoiceIds:tied?leaders:[],selectedPlayerId:selected,selectedWasChameleon,anotherChameleonExists,moreVotesRequired,nextVoteNumber:g.voteNumber+1};
 g.voteHistory.push(result);g.voteResult=result;if(moreVotesRequired)g.phase='voteResult';else finish(g);
}
function applyAction(previous,payload){
 const action=String(payload.action||''),room=roomId(payload.room);let g=previous?migrate(clone(previous)):null;
 if(action==='create'){check(!g,'Room already exists');const p={id:id(payload.playerId),token:token(payload.token),name:name(payload.name),isHost:true,score:0};g={roomId:room,round:0,settings:settings(DEFAULT_SETTINGS,payload.settings),players:[p],kickedIds:[],kickedTokens:[]};reset(g);return g;}
 check(g&&g.roomId===room,'Room not found');const credential=token(payload.token);const p=g.players.find(x=>x.token===credential);
 if(action==='join'){const pid=id(payload.playerId),n=name(payload.name);check(!g.kickedIds.includes(pid)&&!g.kickedTokens.includes(credential),'You were removed from this game.');const existing=g.players.find(x=>x.id===pid);if(existing){check(existing.token===credential,'Player identity mismatch');existing.name=n;return g;}check(!p,'Token already used');check(g.phase==='lobby','Game already started');check(g.players.length<MAX_PLAYERS,'Room is full');g.players.push({id:pid,token:credential,name:n,isHost:false,score:0});return g;}
 check(p,'Invalid player');if(!['vote','guess'].includes(action))check(p.isHost,'Host only');
 const phase=(...phases)=>check(phases.includes(g.phase),'Invalid game phase: '+g.phase);
 switch(action){
 case 'updateSettings':phase('lobby');g.settings=settings(g.settings,payload.patch);break;
 case 'kick':{phase('lobby');const target=g.players.find(x=>x.id===payload.playerId);if(!target)break;check(!target.isHost,'Cannot kick host');g.kickedIds.push(target.id);g.kickedTokens.push(target.token);g.players=g.players.filter(x=>x!==target);break;}
 case 'startRound':{phase('lobby');check(g.players.length>=MIN_PLAYERS,'Need more players');const options=Array.isArray(payload.options)?[...new Set(payload.options.slice(0,32).map(x=>String(x).trim().slice(0,60)).filter(Boolean))]:[];check(options.length>=2,'Topic needs at least 2 options');const min=g.settings.chameleonCountMin,max=g.settings.chameleonCountMax,limit=Math.max(1,g.players.length-1);check(min<=max&&max<=limit,'Invalid Chameleon range for player count');reset(g);g.round++;g.phase='playing';g.roundOptions=options;g.secretWord=options[Math.floor(Math.random()*options.length)];const ids=shuffle(g.players.map(x=>x.id));let count=min+Math.floor(Math.random()*(max-min+1));if(g.settings.allowZeroChameleons&&Math.random()<0.25)count=0;g.chameleonIds=ids.slice(0,count);g.firstCluePlayerId=ids[0];g.roundScores=Object.fromEntries(g.players.map(x=>[x.id,0]));break;}
 case 'openVoting':phase('playing','voteResult');if(g.phase==='voteResult'){check(g.voteResult.moreVotesRequired,'No more votes required');g.voteNumber++;g.votes={};g.skippedVoterIds=[];g.skippedGuessIds=[];}g.phase='voting';break;
 case 'vote':phase('voting');check(voter(g,p),'Not eligible to vote');if(own(g.votes,p.id))break;check(!g.skippedVoterIds.includes(p.id),'Your vote was skipped');check(payload.choice!==p.id&&(payload.choice===NONE||g.players.some(x=>x.id===payload.choice&&active(g,x))),'Invalid vote');g.votes[p.id]=payload.choice;break;
 case 'guess':phase('voting');check(guesser(g,p),'Not eligible to guess');if(own(g.guesses,p.id))break;check(!g.skippedGuessIds.includes(p.id),'Your guess was skipped');check(g.roundOptions.includes(payload.word),'Invalid word');g.guesses[p.id]=payload.word;break;
 case 'skipPlayer':{phase('voting');const target=g.players.find(x=>x.id===payload.playerId);check(target&&target.id!==p.id,'Invalid player to skip');if(voter(g,target)&&!own(g.votes,target.id)&&!g.skippedVoterIds.includes(target.id))g.skippedVoterIds.push(target.id);if(guesser(g,target)&&!own(g.guesses,target.id)&&!g.skippedGuessIds.includes(target.id))g.skippedGuessIds.push(target.id);break;}
 case 'reveal':phase('voting');resolveBallot(g);break;
 case 'newRound':phase('revealed');reset(g);break;
 case 'restart':for(const x of g.players)x.score=0;g.round=0;reset(g);break;
 default:throw new Error('Unknown action: '+action);
 }return g;
}
function viewFor(state,playerId){if(!state)return {ok:false,error:'Room not found'};const g=migrate(clone(state));const p=g.players.find(x=>x.id===playerId);if(!p)return {ok:false,error:g.kickedIds.includes(playerId)?'You were removed from this game.':'You are not joined to this game.'};const visible=['playing','voting','voteResult'].includes(g.phase);const canVote=g.phase==='voting'&&voter(g,p)&&!g.skippedVoterIds.includes(p.id);const canGuessWord=g.phase==='voting'&&guesser(g,p)&&!own(g.guesses,p.id)&&!g.skippedGuessIds.includes(p.id);
 return {ok:true,game:{roomId:g.roomId,phase:g.phase,round:g.round,settings:g.settings,players:g.players.map(({id,name,isHost,score})=>({id,name,isHost,score,connected:true})),firstCluePlayerId:g.firstCluePlayerId,options:g.roundOptions,voteNumber:g.voteNumber,eliminatedPlayerIds:g.eliminatedPlayerIds,caughtChameleonIds:g.caughtChameleonIds,voteResult:g.phase==='voteResult'?g.voteResult:null,votedPlayerIds:Object.keys(g.votes),skippedVoterIds:g.skippedVoterIds,eligibleVoterCount:g.players.filter(x=>voter(g,x)).length,allVotesSubmitted:g.phase==='voting'&&allVotes(g),reveal:g.phase==='revealed'?g.reveal:null},me:{id:p.id,name:p.name,isHost:p.isHost,score:p.score,isChameleon:visible&&chameleon(g,p),word:visible&&!chameleon(g,p)?g.secretWord:null,isEliminated:!active(g,p),canVote,canGuessWord,voteSkipped:g.skippedVoterIds.includes(p.id),hasVoted:own(g.votes,p.id),guessSubmitted:own(g.guesses,p.id)}};
}

// Google Apps Script HTTP/storage adapter. Generated together with game/engine.mjs.
// All writes and reads are serialized by ScriptLock; no stale cache for game state.
function keyFor(room){return 'room:'+room;}
function readEnvelope(room){
 const props=PropertiesService.getScriptProperties(), key=keyFor(room), raw=props.getProperty(key);if(!raw)return null;
 const value=JSON.parse(raw);if(!value.chunkVersion)return {state:value,receipts:[]}; // original backend format
 let encoded='';for(let i=0;i<value.parts;i++){const part=props.getProperty(key+':'+value.chunkVersion+':'+i);if(part===null)throw new Error('Incomplete room storage');encoded+=part;}return JSON.parse(encoded);
}
function writeEnvelope(room,envelope){
 const props=PropertiesService.getScriptProperties(),key=keyFor(room),old=JSON.parse(props.getProperty(key)||'null'),version=Utilities.getUuid(),data=JSON.stringify(envelope),parts={};
 // Max 9KB/property: 1800 UTF-16 code units <= 7200 UTF-8 bytes. Avoid splitting surrogate pairs.
 const chars=Array.from(data);let n=0;for(let i=0;i<chars.length;i+=1800)parts[key+':'+version+':'+n++]=chars.slice(i,i+1800).join('');
 try{props.setProperties(parts);props.setProperty(key,JSON.stringify({chunkVersion:version,parts:n}));}catch(e){Object.keys(parts).forEach(k=>props.deleteProperty(k));throw e;}
 if(old&&old.chunkVersion)for(let i=0;i<old.parts;i++)props.deleteProperty(key+':'+old.chunkVersion+':'+i);
}
function requestKey(room,token,requestId){return 'req:'+Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,JSON.stringify([room,token,requestId])));}
function errorReceipt(room,token,requestId,error){if(requestId)CacheService.getScriptCache().put(requestKey(room,token,requestId),JSON.stringify({id:requestId,ok:false,error:error.message||String(error)}),600);}
function receiptFor(envelope,room,credential,requestId){if(!requestId)return null;const key=requestKey(room,credential,requestId);return envelope?.receipts.find(r=>r.key===key)?.result||JSON.parse(CacheService.getScriptCache().get(key)||'null');}
function respond(callback,data){const cb=/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(callback||'')?callback:'callback';return ContentService.createTextOutput(cb+'('+JSON.stringify(data)+');').setMimeType(ContentService.MimeType.JAVASCRIPT);}
function doGet(e){const p=e?.parameter||{},lock=LockService.getScriptLock();let result;try{lock.waitLock(5000);const room=roomId(p.room),credential=token(p.token),envelope=readEnvelope(room),state=envelope?.state,player=state?.players.find(x=>x.token===credential);const receipt=receiptFor(envelope,room,credential,p.requestId);result=player?viewFor(state,player.id):{ok:false,removed:!!state?.kickedTokens.includes(credential),error:state?.kickedTokens.includes(credential)?'You were removed from this game.':state?'You are not joined to this game.':'Room not found'};if(receipt)result.receipt=receipt;result.backendError=null;}catch(e){result={ok:false,error:e.message||String(e)};}finally{if(lock.hasLock())lock.releaseLock();}return respond(p.callback,result);}
function doPost(e){const lock=LockService.getScriptLock();let p,room,credential,requestId;try{lock.waitLock(5000);p=JSON.parse(e?.parameter?.payload||'{}');room=roomId(p.room);credential=token(p.token);requestId=typeof p.requestId==='string'&&p.requestId.length<=100?p.requestId:null;const envelope=readEnvelope(room);if(receiptFor(envelope,room,credential,requestId))return ContentService.createTextOutput('ok');
 const state=envelope?.state; // legacy clients may omit the request ID or round guard
 if(state&&p.expectedRound!==undefined&&p.action!=='join'&&p.action!=='create'&&(state.round!==p.expectedRound||state.phase!==p.expectedPhase||(state.voteNumber||1)!==p.expectedVote))throw new Error('Game changed; refresh and try again.');
 // Idempotent creation retry for the same authenticated creator, even if older receipt was pruned.
 const next=p.action==='create'&&state?.players.some(x=>x.id===p.playerId&&x.token===credential&&x.isHost)?state:applyAction(state||null,p);
 const receipts=(envelope?.receipts||[]).slice(-95);if(requestId)receipts.push({key:requestKey(room,credential,requestId),result:{id:requestId,ok:true}});writeEnvelope(room,{state:next,receipts});return ContentService.createTextOutput('ok');
 }catch(error){if(room&&credential&&requestId)errorReceipt(room,credential,requestId,error);console.error(error.stack||error);return ContentService.createTextOutput('error');}finally{if(lock.hasLock())lock.releaseLock();}}
