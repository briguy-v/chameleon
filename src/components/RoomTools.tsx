import {useEffect,useRef,useState} from 'react';
import QRCode from 'qrcode';
import {HelpButton} from './Dialogs';
import {API_URL} from '../adapters/google';
import {MODES,type Session} from '../adapters/types';
import styles from '../styles/styles.module.scss';
export function inviteUrl(session:Session){const u=new URL(location.href);u.search='';u.hash='';u.searchParams.set('room',session.roomId);u.searchParams.set('transport',session.mode);if(session.mode==='google'&&session.googleUrl&&session.googleUrl!==API_URL)u.searchParams.set('google',session.googleUrl);return u.toString();}
export function RoomTools({session,status,onLeave,phase}:{session:Session;status:string;onLeave:()=>void;phase:string}){
  const [open,setOpen]=useState(false),[qr,setQr]=useState(''),[error,setError]=useState(''),[copied,setCopied]=useState(false);const trigger=useRef<HTMLButtonElement>(null);const dialog=useRef<HTMLDialogElement>(null);const url=inviteUrl(session);
  useEffect(()=>{if(!open)return;let alive=true;setQr('');setError('');setCopied(false);void QRCode.toDataURL(url,{width:300,margin:3,errorCorrectionLevel:'M'}).then(data=>{if(alive)setQr(data);}).catch(()=>{if(alive)setError('Could not render QR code; copy the invite link instead.');});dialog.current?.showModal();return()=>{alive=false;};},[open,url]);
  function close(){dialog.current?.close();setOpen(false);trigger.current?.focus();}
  return <><aside className={styles.roomTools}><span title={status}>{MODES[session.mode]} · {status}</span><HelpButton key={phase} phase={phase}/><button ref={trigger} type="button" onClick={()=>setOpen(true)}>Share / QR</button><button type="button" onClick={onLeave}>Exit room</button></aside>
    {open&&<dialog ref={dialog} className={styles.inviteDialog} onCancel={e=>{e.preventDefault();close();}} onClick={e=>{if(e.target===e.currentTarget)close();}}><section><h2>Join room {session.roomId}</h2><p>{MODES[session.mode]} · Scan to join</p>{qr&&<img width={300} height={300} src={qr} alt={`QR invite to room ${session.roomId}`} />}{error&&<p role="alert">{error}</p>}<input readOnly value={url} aria-label="Invite link" onFocus={e=>e.target.select()}/><button type="button" onClick={()=>void (navigator.clipboard?.writeText(url)??Promise.reject(new Error('Clipboard unavailable'))).then(()=>setCopied(true)).catch(()=>setError('Copy the link manually.'))}>{copied?'Copied':'Copy link'}</button>{typeof navigator.share==='function'&&<button type="button" onClick={()=>void navigator.share({title:'Join Chameleon',url}).catch(()=>{})}>Share link</button>}<button type="button" onClick={close} autoFocus>Close</button></section></dialog>}
  </>;
}
