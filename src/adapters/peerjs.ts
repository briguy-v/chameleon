import Peer, {type DataConnection} from 'peerjs';
import {iceServers, type Wire, type WireHandlers} from './types';
// A bounded deterministic slot directory; lower slots initiate links to higher slots.
// No PeerServer peer-listing permission or separate game server is needed.
export function peerjsWire(room:string,h:WireHandlers):Wire {
  const LIMIT=12, prefix=`chameleon-v2-${location.hostname.replace(/[^a-z0-9]/gi,'-')}-${room}-`;
  let peer:Peer|undefined, slot=-1, stopped=false, timer:ReturnType<typeof setInterval>|undefined, retry:ReturnType<typeof setTimeout>|undefined,claimTimeout:ReturnType<typeof setTimeout>|undefined;
  const links=new Map<string,DataConnection>();
  const pending=new Map<string,ReturnType<typeof setTimeout>>();
  function close(id:string,c:DataConnection){if(links.get(id)!==c)return;clearTimeout(pending.get(id));pending.delete(id);links.delete(id);h.close(id);}
  function attach(c:DataConnection){const id=c.peer;if(stopped||!id.startsWith(prefix)||links.has(id)){c.close();return;}links.set(id,c);
    pending.set(id,setTimeout(()=>{if(!c.open){close(id,c);c.close();}},6500));
    c.on('open',()=>{if(stopped||links.get(id)!==c)return;clearTimeout(pending.get(id));pending.delete(id);h.open(id);});
    c.on('data',data=>{if(links.get(id)===c)h.message(id,data);});c.on('close',()=>close(id,c));c.on('error',()=>{close(id,c);c.close();});
  }
  function scan(){if(!peer?.open||peer.disconnected)return;for(let i=slot+1;i<LIMIT;i++){const id=prefix+i;if(!links.has(id))attach(peer.connect(id,{serialization:'json',reliable:true}));}}
  function claim(i:number){if(stopped)return;if(i>=LIMIT){h.status('PeerJS room full or slots unavailable; retrying');retry=setTimeout(()=>claim(0),5000);return;}
    const p=new Peer(prefix+i,{config:{iceServers:iceServers()}});peer=p;
    clearTimeout(claimTimeout);const timeout=claimTimeout=setTimeout(()=>{if(!stopped&&peer===p&&!p.open){peer=undefined;p.destroy();retry=setTimeout(()=>claim(i),2000);}},12000);
    p.on('open',()=>{clearTimeout(timeout);if(stopped||peer!==p){p.destroy();return;}slot=i;h.status('PeerJS discovery ready');clearInterval(timer);timer=setInterval(scan,7500);scan();});
    p.on('connection',attach);
    p.on('disconnected',()=>{if(stopped||peer!==p)return;h.status('Reconnecting PeerJS signaling');retry=setTimeout(()=>{if(!stopped&&peer===p&&!p.destroyed&&p.disconnected){try{p.reconnect();}catch{peer=undefined;clearInterval(timer);for(const c of links.values())c.close();links.clear();for(const t of pending.values())clearTimeout(t);pending.clear();p.destroy();slot=-1;claim(0);}}},2000);});
    p.on('error',e=>{if(stopped||peer!==p)return;if(e.type==='peer-unavailable')return;clearTimeout(timeout);if(e.type==='unavailable-id'&&slot<0){peer=undefined;p.destroy();claim(i+1);return;}h.status(`PeerJS: ${e.type}`);if(p.destroyed||e.type==='unavailable-id'||!p.open){peer=undefined;clearInterval(timer);for(const c of links.values())c.close();links.clear();p.destroy();slot=-1;retry=setTimeout(()=>claim(0),2500);}});
  }
  return {start(){claim(0);},stop(){stopped=true;clearInterval(timer);clearTimeout(retry);clearTimeout(claimTimeout);for(const t of pending.values())clearTimeout(t);for(const c of links.values())c.close();links.clear();pending.clear();peer?.destroy();peer=undefined;},peers(){return [...links].filter(([,c])=>c.open).map(([id])=>id);},send(id,data){const c=links.get(id);if(c?.open)c.send(data);}};
}
