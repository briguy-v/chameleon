const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

// Run with Vite running locally. All game-service traffic is intercepted;
// these tests never create or change real rooms.
for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 1000 }]) {
for (const scenario of [
  { name: 'returning host', create: false, host: true },
  { name: 'new host', create: true, host: true },
  { name: 'regular player', create: false, host: false },
  { name: 'server revokes host role', create: true, host: false },
  { name: 'legacy server omits host flag', create: true, host: undefined },
]) {
  test(`${scenario.name} at ${viewport.width}px`, async () => {
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport });
      page.setDefaultTimeout(5000);
      await page.route("https://cdn.jsdelivr.net/**", route => route.abort());
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.addInitScript(theme => localStorage.setItem('theme', theme),
        viewport.width === 390 ? 'light' : 'dark');
      const actions = [];
      const receipts = new Set();
      let phase = 'lobby';
      const settings = {
        topic: 'Animals', chameleonCount: 1, chameleonCountMin: 1,
        chameleonCountMax: 1, allowZeroChameleons: false,
        chameleonVotesCount: true, scoring: {},
      };
      await page.route('https://script.google.com/**', async route => {
        const request = route.request();
        if (request.method() === 'POST') {
          const action = JSON.parse(new URLSearchParams(request.postData()).get('payload'));
          actions.push(action); receipts.add(action.requestId);
          if (action.action === 'startRound') phase = 'playing';
          await route.fulfill({ status: 200, body: '' });
        } else {
          const callback = new URL(request.url()).searchParams.get('callback');
          const requestId = new URL(request.url()).searchParams.get('requestId');
          const result = { ok: true, ...(receipts.has(requestId)?{receipt:{id:requestId,ok:true}}:{}), game: { roomId: 'ABCD', phase, round: 1,
            settings, players: [{ id: 'me', name: 'Alice', score: 0, isHost: scenario.host },
              { id: 'other', name: 'Bob', score: 0 }] },
            me: { isHost: scenario.host, isChameleon: false, word: 'Giraffe' } };
          await route.fulfill({ contentType: 'application/javascript',
            body: `${callback}(${JSON.stringify(result)});` });
        }
      });
      await page.goto(`${process.env.TEST_BASE_URL || 'http://127.0.0.1:5180'}/`, { waitUntil: 'domcontentloaded' });
      await page.getByRole('button',{name:'How to play'}).click();
      await page.getByRole('dialog',{name:'Create or join'}).waitFor();
      await page.getByRole('button',{name:'Done',exact:true}).click();
      assert.equal(await page.getByLabel('Connection type').inputValue(),'google');
      assert.equal(await page.getByRole('link',{name:'bluwaterdogz.github.io'}).getAttribute('href'),'https://bluwaterdogz.github.io/');
      await page.getByPlaceholder('Name', { exact: true }).fill('Alice');
      if (!scenario.create) await page.getByPlaceholder('ABCD').fill('ABCD');
      await page.getByRole('button', { name: scenario.create ? 'Create game' : 'Join game', exact: true }).click();
      await page.getByRole('heading', { name: 'Players', exact: true }).waitFor();
      await page.getByRole('button',{name:'Share / QR',exact:true}).click();
      await page.getByRole('dialog').waitFor();
      const url = await page.getByRole('textbox',{name:'Invite link'}).inputValue();
      assert.equal(new URL(url).searchParams.get('transport'),'google');
      assert.equal(new URL(url).searchParams.has('token'),false);
      await page.getByRole('img',{name:/QR invite/}).waitFor();
      await page.getByRole('button',{name:'Close',exact:true}).click();
      const start = page.getByRole('button', { name: 'Start game', exact: true });
      const host = scenario.host === true;
      assert.equal(await start.count(), host ? 1 : 0, 'Only the current host can start');
      if (host) {
        await page.getByRole('button',{name:'Game settings',exact:true}).click();
        await page.getByRole('button',{name:'Points',exact:true}).click();
        await page.getByLabel('Player votes correctly',{exact:true}).fill('4');
        await page.getByRole('button',{name:'Game',exact:true}).click();
        await page.getByRole('button',{name:'Points',exact:true}).click();
        assert.equal(await page.getByLabel('Player votes correctly',{exact:true}).inputValue(),'4');
        await page.getByRole('button',{name:'Save settings'}).click();
        await page.getByRole('dialog',{name:'Game settings'}).waitFor({state:'hidden'});
        assert.equal(actions.find(a=>a.action==='updateSettings').patch.scoring.correctVote,4);
        const position = await start.boundingBox();
        assert.ok(position.y + position.height <= viewport.height, 'Start is visible before settings on mobile');
        await start.click();
        await page.getByRole('heading', { name: 'Giraffe', exact: true }).waitFor();
        const action = actions.find(action => action.action === 'startRound');
        assert.ok(action?.options.includes('Giraffe'), 'Starting sends the selected topic words');
        assert.ok(action.token && action.room, 'Starting retains room credentials');
        assert.equal(await page.getByRole('button', { name: 'Vote', exact: true }).count(), 1,
          'Host retains controls after starting');
      }
      await page.getByRole('button',{name:'How to play'}).click();
      await page.getByRole('dialog',{name:host?'Give a clue':'Get ready'}).waitFor();
      await page.getByRole('button',{name:'Done',exact:true}).click();
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true,'No horizontal overflow');
      assert.deepEqual(errors, [], "No browser runtime errors");
    } finally {
      await browser.close();
    }
  });
}
}

test('custom Google deployment is used for writes, reads and invite links',async()=>{
  const browser=await chromium.launch();try{
    const page=await browser.newPage({viewport:{width:390,height:844}});const endpoint='https://script.google.com/macros/s/TEST_DEPLOYMENT/exec';
    let post,reads=0;page.on('dialog',d=>d.accept());
    await page.route('https://script.google.com/**',async route=>{
      const req=route.request();assert.equal(new URL(req.url()).origin+new URL(req.url()).pathname,endpoint);
      if(req.method()==='POST'){post=JSON.parse(new URLSearchParams(req.postData()).get('payload'));return route.fulfill({status:200,body:''});}
      reads++;const q=new URL(req.url()).searchParams;const result={ok:true,receipt:post?{id:post.requestId,ok:true}:undefined,game:{roomId:post?.room||'ABCD',phase:'lobby',round:0,settings:{topic:'Animals',scoring:{},chameleonCountMin:1,chameleonCountMax:1},players:[{id:'alice',name:'Alice',isHost:true,score:0}]},me:{isHost:true}};return route.fulfill({contentType:'application/javascript',body:`${q.get('callback')}(${JSON.stringify(result)});`});
    });
    await page.goto(`${process.env.TEST_BASE_URL||'http://127.0.0.1:5180'}/`);
    await page.getByRole('button',{name:'Settings',exact:true}).click();await page.getByLabel('Google Apps Script URL').fill(endpoint);await page.getByRole('button',{name:'Done',exact:true}).click();
    await page.getByPlaceholder('Name',{exact:true}).fill('Alice');await page.getByRole('button',{name:'Create game',exact:true}).click();await page.getByRole('heading',{name:'Players',exact:true}).waitFor();
    assert.equal(post.action,'create');assert.ok(reads>0);await page.getByRole('button',{name:'Share / QR'}).click();const invite=new URL(await page.getByRole('textbox',{name:'Invite link'}).inputValue());assert.equal(invite.searchParams.get('google'),endpoint);assert.ok(!invite.searchParams.has('token'));
    const guest=await browser.newPage();await guest.goto(invite.toString());await guest.getByRole('button',{name:'Settings',exact:true}).click();assert.equal(await guest.getByLabel('Google Apps Script URL').inputValue(),endpoint);
  }finally{await browser.close();}
});
