export type Mode = 'google' | 'peerjs' | 'trystero';
export const MODES: Record<Mode, string> = {google:'Google Apps Script', peerjs:'PeerJS', trystero:'Trystero'};
export function parseMode(value: string | null): Mode { return value && Object.prototype.hasOwnProperty.call(MODES,value) ? value as Mode : 'google'; }
export interface Session {roomId:string; token:string; playerId:string; name:string; isHost:boolean; mode:Mode; creating:boolean; googleUrl?:string}
export interface Options extends Session {settings:Record<string,unknown>; onState:(result:any)=>void; onError:(error:unknown)=>void; onStatus:(status:string)=>void}
export interface GameTransport {start():void; stop():void; refresh():Promise<void>; sendAction(action:string,extra?:Record<string,unknown>):Promise<void>}
export interface WireHandlers {message:(peer:string,data:unknown)=>void; open:(peer:string)=>void; close:(peer:string)=>void; status:(text:string)=>void}
// The wire carries opaque messages only. No game state or election rules here.
export interface Wire {start():void; stop():void; send(peer:string,data:unknown):void; peers():string[]}
export const ICE: RTCIceServer[] = [{urls:'stun:stun.l.google.com:19302'}];
// Optional per-deployment runtime configuration. Supply short-lived TURN credentials, not static secrets.
export function iceServers():RTCIceServer[]{const extra=(globalThis as typeof globalThis & {__CHAMELEON_ICE_SERVERS__?:RTCIceServer[]}).__CHAMELEON_ICE_SERVERS__;return [...ICE,...(Array.isArray(extra)?extra:[])];}
export function delay(ms:number) {return new Promise<void>(resolve=>setTimeout(resolve,ms));}
