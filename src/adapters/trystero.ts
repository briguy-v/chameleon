import {joinRoom} from 'trystero';
import {iceServers,type Wire,type WireHandlers} from './types';
export function trysteroWire(roomId:string,h:WireHandlers):Wire {
  let room:ReturnType<typeof joinRoom>|undefined, send:((peer:string,data:unknown)=>void)|undefined;
  const peers=new Set<string>();let off:(()=>void)[]=[];
  return {start(){const r=joinRoom({appId:`${location.hostname}/chameleon-v2`,rtcConfig:{iceServers:iceServers()}},roomId);room=r;const a=r.makeAction<string>('game-wire-v2');
    off=[r.onPeerJoin(({peerId})=>{peers.add(peerId);h.open(peerId);},{replay:true}),r.onPeerLeave(({peerId})=>{peers.delete(peerId);h.close(peerId);}),a.onMessage((data,{peerId})=>{try{h.message(peerId,JSON.parse(data));}catch{/* invalid data */}}),r.onError(e=>h.status(`Trystero: ${e.message}`))];
    send=(peer,data)=>{void a.send(JSON.stringify(data),{target:peer}).catch(()=>{});};h.status('Discovering Trystero peers');},stop(){off.forEach(f=>f());off=[];const old=room;room=undefined;void Promise.resolve(old?.leave()).catch(()=>{});peers.clear();send=undefined;},peers:()=>[...peers],send(peer,data){send?.(peer,data);}};
}
