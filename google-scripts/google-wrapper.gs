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
