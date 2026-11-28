import type {GameTransport,Options} from './types';
import {delay} from './types';
export const API_URL = 'https://script.google.com/macros/s/AKfycbxZrmDnPA3a9DLbkaOcPWsQ1vGRcZ9-zTxg1vkymUGZ9gFVTvzH0Cjk9VTSyunxysOz/exec';
// JSONP executes code from the deployment in the page. Only accept Google's HTTPS web-app URLs.
export function validGoogleUrl(value:string):string|null {try{const u=new URL(value.trim());return u.origin==='https://script.google.com'&&!u.username&&!u.password&&!u.search&&!u.hash&&/^\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(u.pathname)?u.href:null;}catch{return null;}}
function apiGet(url:string,room:string,token:string,requestId?:string):Promise<any>{return new Promise((resolve,reject)=>{
 const callback=`__chameleon_${Date.now()}_${Math.random().toString(36).slice(2)}`,script=document.createElement('script');const w=window as unknown as Record<string,unknown>;
 const cleanup=()=>{clearTimeout(timer);delete w[callback];script.remove();};const timer=setTimeout(()=>{cleanup();reject(new Error('Google service timed out'));},10000);
 w[callback]=(result:unknown)=>{cleanup();resolve(result);};script.onerror=()=>{cleanup();reject(new Error('Could not reach Google game service'));};
 const params=new URLSearchParams({room,token,callback,_:String(Date.now())});if(requestId)params.set('requestId',requestId);script.src=`${url}?${params}`;document.body.appendChild(script);
});}
async function apiPost(url:string,payload:Record<string,unknown>){const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),10000);try{await fetch(url,{method:'POST',mode:'no-cors',body:new URLSearchParams({payload:JSON.stringify(payload)}),signal:ctrl.signal});}finally{clearTimeout(timer);}}
export function googleTransport(o:Options):GameTransport{
 const validatedUrl=validGoogleUrl(o.googleUrl||API_URL);if(!validatedUrl)throw new Error('Invalid Google Apps Script deployment URL');
 const url:string=validatedUrl;
 let stopped=false,busy=false,initialized=false,actionBusy=false,last:any=null,timer:ReturnType<typeof setInterval>|undefined;
 function receive(result:any){if(stopped)return;if(result.ok){last=result.game;o.onState(result);o.onStatus('Connected · Google');}else{o.onStatus('Waiting for Google');if(initialized||result.removed)o.onState(result);}}
 async function refresh(){if(stopped||busy||actionBusy)return;busy=true;try{receive(await apiGet(url,o.roomId,o.token));}catch(e){if(!stopped){o.onError(e);o.onStatus('Reconnecting · Google');}}finally{busy=false;}}
 async function execute(action:string,extra:Record<string,unknown>={}){
  if(stopped)throw new Error('Disconnected');if(actionBusy)throw new Error('Another action is pending');actionBusy=true;while(busy&&!stopped)await delay(25);const requestId=crypto.randomUUID();const payload={...extra,room:o.roomId,token:o.token,action,requestId,...(last&&action!=='join'&&action!=='create'?{expectedRound:last.round,expectedPhase:last.phase,expectedVote:last.voteNumber??1}:{})};
  try{for(let i=0;i<4&&!stopped;i++){try{await apiPost(url,payload);}catch{/* request may already have reached server */}for(let j=0;j<3&&!stopped;j++){try{const result=await apiGet(url,o.roomId,o.token,requestId);receive(result);if(result.receipt?.id===requestId){if(!result.receipt.ok)throw new Rejected(result.receipt.error);return;}}catch(e){if(e instanceof Rejected)throw e;}await delay(500*(j+1));}o.onStatus('Retrying · Google');await delay(500*2**i);}throw new Error('No action confirmation. Check that the updated Apps Script is deployed, then refresh.');}finally{actionBusy=false;}
 }
 class Rejected extends Error{}
 async function init(){try{await execute(o.creating?'create':'join',{playerId:o.playerId,name:o.name,settings:o.settings});initialized=true;await refresh();}catch(e){if(!stopped){o.onError(e);o.onStatus('Google connection needs attention');}}}
 return {start(){o.onStatus('Connecting · Google');void init();timer=setInterval(()=>void refresh(),6000);},stop(){stopped=true;clearInterval(timer);},refresh,sendAction:execute};
}
