// Run against the actual Vite site with the Playwright package installed.
// Google uses the REAL Apps Script wrapper, with Google platform services mocked
// locally, unless E2E_GOOGLE_URL is explicitly supplied (a TEST deployment).
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
const {createHash,randomUUID}=require('node:crypto');
const root=process.env.E2E_PROJECT_DIR||path.resolve(__dirname,'../..');
const base=process.env.TEST_BASE_URL||'http://127.0.0.1:5180/';
const liveGoogle=process.env.E2E_GOOGLE_URL;
const mockGoogle='https://script.google.com/macros/s/E2E_TEST_ONLY/exec';
const modes=(process.env.E2E_MODES||'google,peerjs,trystero').split(',');
assert.ok(modes.every(mode=>['google','peerjs','trystero'].includes(mode)), 'Unsupported E2E mode');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function createBackend(){
 const props=new Map(),cache=new Map();let locked=false;
 const storage={getProperty:k=>props.get(k)??null,setProperty(k,v){assert.ok(Buffer.byteLength(v)<9000,'Apps Script property size');props.set(k,v);},setProperties(o){for(const [k,v] of Object.entries(o))this.setProperty(k,v);},deleteProperty:k=>props.delete(k)};
 const context=vm.createContext({PropertiesService:{getScriptProperties:()=>storage},CacheService:{getScriptCache:()=>({get:k=>cache.get(k)??null,put:(k,v)=>cache.set(k,v),remove:k=>cache.delete(k)})},Utilities:{getUuid:randomUUID,DigestAlgorithm:{SHA_256:'sha256'},computeDigest:(a,d)=>createHash(a).update(d).digest(),base64EncodeWebSafe:d=>d.toString('base64url')},LockService:{getScriptLock:()=>({waitLock(){assert.equal(locked,false);locked=true;},hasLock:()=>locked,releaseLock(){locked=false;}})},ContentService:{MimeType:{JAVASCRIPT:'js',TEXT:'text'},createTextOutput:value=>({value,setMimeType(){return this;}})},console:{error(){}}});
 vm.runInContext(fs.readFileSync(path.join(root,'google-scripts/chameleon.gs'),'utf8'),context);
 return async route=>{const req=route.request(),q=new URL(req.url()).searchParams;let result;if(req.method()==='POST'){result=context.doPost({parameter:Object.fromEntries(new URLSearchParams(req.postData()))});}else{result=context.doGet({parameter:Object.fromEntries(q)});}await route.fulfill({status:200,contentType:req.method()==='GET'?'application/javascript':'text/plain',body:result.value});};
}
const button=(p,name)=>p.getByRole('button',{name,exact:true});
const heading=(p,name)=>p.getByRole('heading',{name,exact:true});
async function help(p,title){await button(p,'How to play').click();await p.getByRole('dialog',{name:title}).waitFor();await button(p,'Done').click();}
async function invite(p,mode){await button(p,'Share / QR').click();await p.getByRole('img',{name:/QR invite/}).waitFor();const url=await p.getByRole('textbox',{name:'Invite link'}).inputValue();const params=new URL(url).searchParams;assert.equal(params.get('transport'),mode);assert.ok(params.get('room'));assert.equal(params.has('token'),false);await button(p,'Close').click();return url;}
async function layout(p){assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),true,'Page must not overflow horizontally');}
async function both(pages,fn){await Promise.all(pages.map(fn));}
async function refresh(p){const b=button(p,'Refresh');if(await b.count())await b.first().click();}
async function settings(host,{votes=true}={}){await button(host,'Game settings').click();const d=host.getByRole('dialog',{name:'Game settings'});await d.getByLabel('Chameleon votes count').setChecked(votes);await button(host,'Points').click();await d.getByLabel('Player votes correctly',{exact:true}).fill('4');await button(host,'Game').click();await button(host,'Points').click();assert.equal(await d.getByLabel('Player votes correctly',{exact:true}).inputValue(),'4');await button(host,'Save settings').click();await d.waitFor({state:'hidden'});}
async function voteRound(host,guest,{tie=true}={}){
 const pages=[host,guest];await button(host,'Start game').click();await both(pages,p=>heading(p,'Possible words').waitFor());await both(pages,p=>help(p,'Give a clue'));await both(pages,layout);
 const roles=await Promise.all(pages.map(p=>heading(p,'You are the Chameleon').count()));assert.equal(roles[0]+roles[1],1);const cham=roles[0]?host:guest,regular=roles[0]?guest:host;
 const word=await regular.locator('section').filter({hasText:'SECRET WORD'}).getByRole('heading',{level:1}).innerText();assert.equal(await cham.getByText('SECRET WORD',{exact:true}).count(),0);
 await button(host,'Vote').click();await both(pages,p=>heading(p,'Vote 1').waitFor());await both(pages,p=>help(p,'Cast your vote'));
 assert.equal(await button(host,'Reveal').count(),0,'Reveal must wait for submissions');
 if(tie){await Promise.all([button(host,'Bob').click(),button(guest,'Alice').click()]);await both(pages,p=>p.getByText('Vote submitted',{exact:true}).waitFor());}
 else {await button(regular,roles[0]?'Alice':'Bob').click();assert.equal(await cham.getByRole('heading',{name:'Who is the Chameleon?'}).count(),0);}
 await cham.locator('section').filter({has:cham.getByRole('heading',{name:'Guess the secret word'})}).getByRole('button',{name:word,exact:true}).click();await cham.getByText('Guess submitted',{exact:true}).waitFor();await button(host,'Reveal').click();
 if(tie){await both(pages,p=>heading(p,'Vote result').waitFor());await both(pages,p=>p.getByText(/No one is eliminated/).waitFor());await both(pages,p=>help(p,'Vote result'));await both(pages,layout);await button(host,'Vote again').click();await both(pages,p=>heading(p,'Vote 2').waitFor());assert.equal(await cham.getByRole('heading',{name:'Guess the secret word'}).count(),0);await Promise.all(pages.map(p=>button(p,'No one / abstain').click()));await button(host,'Reveal').click();}
 await both(pages,p=>heading(p,'Results').waitFor());await both(pages,p=>help(p,'Round results'));await both(pages,layout);await both(pages,p=>heading(p,'Voting history').waitFor());
 const revealed=await Promise.all(pages.map(p=>p.getByText(/The word was/).innerText()));assert.equal(revealed[0],revealed[1]);assert.ok(revealed[0].includes(word));
 const totals=await Promise.all(pages.map(p=>p.getByText(/\d+ total$/).allTextContents()));assert.deepEqual(totals[0].sort(),totals[1].sort());assert.equal(await button(guest,'New round').count(),0);
}
for(const mode of modes)test(`${mode}: two browsers, desktop/mobile, complete rounds and reconnect`,{timeout:420000},async()=>{
 const browsers=[],pages=[],errors=[];const backend=mode==='google'&&!liveGoogle?createBackend():null;
 const launch=async(viewport)=>{const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});browsers.push(browser);const page=await browser.newPage({viewport});page.setDefaultTimeout(90000);page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());if(backend)await page.route('https://script.google.com/**',backend);pages.push(page);return page;};
 try{
  const host=await launch({width:1440,height:900}),guest=await launch({width:390,height:844});await host.goto(base);assert.equal(await host.getByLabel('Connection type').inputValue(),'google');assert.deepEqual(await host.getByLabel('Connection type').locator('option').evaluateAll(options=>options.map(o=>o.value)),['google','peerjs','trystero']);await help(host,'Create or join');await layout(host);assert.equal(await host.getByRole('link',{name:'bluwaterdogz.github.io'}).getAttribute('href'),'https://bluwaterdogz.github.io/');
  await host.getByLabel('Connection type').selectOption(mode);
  if(mode==='google'){await button(host,'Settings').click();await host.getByLabel('Google Apps Script URL').fill(liveGoogle||mockGoogle);await button(host,'Done').click();}
  await host.getByPlaceholder('Name',{exact:true}).fill('Alice');await button(host,'Create game').click();await heading(host,'Players').waitFor();await help(host,'Get ready');const url=await invite(host,mode);
  await guest.goto(url);assert.equal(await guest.getByLabel('Connection type').inputValue(),mode);await help(guest,'Create or join');await guest.getByPlaceholder('Name',{exact:true}).fill('Bob');await button(guest,'Join game').click();await heading(guest,'Players').waitFor();await host.getByText('Bob',{exact:true}).first().waitFor();await guest.getByText('Alice',{exact:true}).first().waitFor();assert.equal(await button(guest,'Start game').count(),0);assert.equal(await button(guest,'Game settings').count(),0);assert.equal(await invite(guest,mode),url);await both(pages,layout);await help(guest,'Get ready');
  await settings(host,{votes:true});await voteRound(host,guest,{tie:true});await button(host,'New round').click();await both(pages,p=>heading(p,'Players').waitFor());
  await guest.reload();await heading(guest,'Players').waitFor();await guest.getByText('Alice',{exact:true}).first().waitFor();assert.equal(await button(guest,'Start game').count(),0);
  await settings(host,{votes:false});await voteRound(host,guest,{tie:false});await button(host,'Restart game / reset scores').click();await both(pages,p=>heading(p,'Players').waitFor());
  if(mode!=='google'){
   // Two voters cannot elect a replacement alone. Check pause and restoration.
   await host.reload();await heading(host,'Players').waitFor();await guest.getByText(/^Alice(?: \(offline\))?$/).first().waitFor();await Promise.any(pages.map(p=>button(p,'Start game').waitFor()));const leaders=await Promise.all(pages.map(p=>button(p,'Start game').count()));assert.equal(leaders[0]+leaders[1],1);await button(leaders[0]?host:guest,'Start game').click();await both(pages,p=>heading(p,'Possible words').waitFor());
  }else{await host.reload();await heading(host,'Players').waitFor();await button(host,'Start game').waitFor();}
  await button(guest,'Exit room').click();await button(guest,'Join game').waitFor();assert.deepEqual(errors,[]);
 }catch(e){fs.mkdirSync(path.join(root,'reports/e2e-failures'),{recursive:true});for(let i=0;i<pages.length;i++){try{await pages[i].screenshot({path:path.join(root,'reports/e2e-failures',`${mode}-${i}.png`),fullPage:true});fs.writeFileSync(path.join(root,'reports/e2e-failures',`${mode}-${i}.txt`),await pages[i].locator('body').innerText());}catch{}}throw e;}finally{await Promise.all(browsers.map(b=>b.close()));}
});
