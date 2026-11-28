import {useEffect,useRef,useState,type ReactNode} from 'react';
import styles from '../styles/styles.module.scss';

export function Popup({title,buttonLabel,buttonText,children,dismissText="Done"}:{title:string;buttonLabel?:string;buttonText:string;dismissText?:string;children:ReactNode|((close:()=>void)=>ReactNode)}) {
  const [open,setOpen]=useState(false);
  const dialog=useRef<HTMLDialogElement>(null),trigger=useRef<HTMLButtonElement>(null);
  useEffect(()=>{if(open)dialog.current?.showModal();},[open]);
  function close(){dialog.current?.close();setOpen(false);trigger.current?.focus();}
  return <><button type="button" ref={trigger} aria-label={buttonLabel||buttonText} aria-haspopup="dialog" onClick={()=>setOpen(true)}>{buttonText}</button>
  {open&&<dialog ref={dialog} className={styles.popup} aria-label={title} onCancel={e=>{e.preventDefault();close();}} onClick={e=>{if(e.target===e.currentTarget)close();}}><section><header className={styles.popupHeader}><h2>{title}</h2><button type="button" onClick={close} aria-label="Close popup" autoFocus>×</button></header>{typeof children==='function'?children(close):children}<button type="button" onClick={close}>{dismissText}</button></section></dialog>}</>;
}
const HELP:Record<string,{title:string;message:string}>={
  home:{title:'Create or join',message:'Enter your name. Create a game and share its invite, or enter a room code to join. Choose the same connection type as the host.'},
  connecting:{title:'Connecting',message:'Wait for the room to load. If it does not, refresh or leave and rejoin.'},
  lobby:{title:'Get ready',message:'The host chooses a topic and game settings. Share the invite with friends, then start when everyone has joined.'},
  playing:{title:'Give a clue',message:'Take turns saying one clue about the secret word. If you are a Chameleon, blend in without knowing the word. Discuss who seems suspicious, then vote.'},
  voting:{title:'Cast your vote',message:'Choose who you suspect, or vote for no one. Chameleons guess the word during the first vote. The host reveals when everyone eligible has submitted.'},
  voteResult:{title:'Vote result',message:'The top suspect is eliminated unless the vote is tied. A tie eliminates nobody. Vote again if the round is not over.'},
  revealed:{title:'Round results',message:'See the Chameleons, secret word and points. The host can start another round or restart the game.'},
  unknown:{title:'Connection problem',message:'Refresh to load the game again. If it still does not work, leave and rejoin.'}
};
export function HelpButton({phase}:{phase:string}){const h=HELP[phase]||HELP.unknown;return <Popup title={h.title} buttonText="?" buttonLabel="How to play"><p>{h.message}</p></Popup>;}

interface Rules {topic:string;chameleonCount?:number;chameleonCountMin?:number;chameleonCountMax?:number;allowZeroChameleons:boolean;chameleonVotesCount?:boolean;scoring:Record<string,number>}
export function GameSettingsForm({settings,topics,scoreFields,playerCount,save,close}:{settings:Rules;topics:string[];scoreFields:string[][];playerCount:number;save:(patch:Rules)=>Promise<boolean>;close:()=>void}){
  const [tab,setTab]=useState<'game'|'points'>('game');
  const [topic,setTopic]=useState(settings.topic);
  const [min,setMin]=useState(String(settings.chameleonCountMin??settings.chameleonCount??1));
  const [max,setMax]=useState(String(settings.chameleonCountMax??settings.chameleonCount??1));
  const [zero,setZero]=useState(settings.allowZeroChameleons);
  const [countVotes,setCountVotes]=useState(settings.chameleonVotesCount??true);
  const [points,setPoints]=useState<Record<string,string>>(()=>Object.fromEntries(scoreFields.map(([key])=>[key,String(settings.scoring[key]??0)])));
  const [saving,setSaving]=useState(false),[error,setError]=useState('');
  // Allow configuring for future arrivals, as well as the players already here.
  const upper=11;
  async function submit(){
    const lo=Number(min),hi=Number(max);
    if(!min||!max||!Number.isInteger(lo)||!Number.isInteger(hi)||lo<1||lo>hi||hi>upper){setTab('game');setError(`Choose a minimum and maximum between 1 and ${upper}.`);return;}
    const scoring=Object.fromEntries(scoreFields.map(([key])=>[key,Number(points[key])]));
    if(scoreFields.some(([key])=>!points[key]?.trim()||!Number.isFinite(scoring[key])||Math.abs(scoring[key])>100)){setTab('points');setError('Enter a points value between -100 and 100 for each rule.');return;}
    setSaving(true);setError('');try{if(await save({topic,chameleonCountMin:lo,chameleonCountMax:hi,allowZeroChameleons:zero,chameleonVotesCount:countVotes,scoring}))close();else setError('Settings could not be saved. Try again.');}catch{setError('Settings could not be saved. Try again.');}finally{setSaving(false);}
  }
  return <form className={styles.settingsForm} onSubmit={e=>{e.preventDefault();void submit();}} noValidate>
    <div className={styles.tabs} role="group" aria-label="Settings section"><button type="button" aria-pressed={tab==='game'} onClick={()=>setTab('game')}>Game</button><button type="button" aria-pressed={tab==='points'} onClick={()=>setTab('points')}>Points</button></div>
    {tab==='game'?<section><label>Topic<select value={topic} onChange={e=>setTopic(e.target.value)}>{topics.map(t=><option key={t}>{t}</option>)}</select></label><div className={styles['range-inputs']}><label>Minimum Chameleons<input type="number" min={1} max={upper} value={min} onChange={e=>setMin(e.target.value)}/></label><label>Maximum Chameleons<input type="number" min={1} max={upper} value={max} onChange={e=>setMax(e.target.value)}/></label></div><p className={styles.muted}>Players in room: {playerCount}. The maximum must fit the group when you start.</p><label className={styles.checkbox}><input type="checkbox" checked={zero} onChange={e=>setZero(e.target.checked)}/> Sometimes have zero Chameleons</label><label className={styles.checkbox}><input type="checkbox" checked={countVotes} onChange={e=>setCountVotes(e.target.checked)}/> Chameleon votes count</label></section>:<section><div className={styles['score-inputs']}>{scoreFields.map(([key,label])=><label key={key}><span>{label}</span><input type="number" min={-100} max={100} step="any" value={points[key]} onChange={e=>setPoints(p=>({...p,[key]:e.target.value}))}/></label>)}</div></section>}
    {error&&<p role="alert" className={styles.error}>{error}</p>}
    <button type="submit" className={styles.primary} disabled={saving}>{saving?'Saving…':'Save settings'}</button>
  </form>;
}
