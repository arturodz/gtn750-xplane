// Run against the local server with playwright-core and Chrome available.
const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
(async () => {
  const browser = await chromium.launch({channel:'chrome'});
  try {
    const page = await browser.newPage({viewport:{width:1024,height:768}, hasTouch:true});
    // Tests never reach the simulator: refuse control writes unless a later route in the test handles them.
    await page.route('**/control',r=>r.fulfill({status:403}));
    // The bridge is open on the local network by default; these checks cover a bridge started with --require-key.
    await page.route('**/pairing.js',async r=>{const res=await r.fetch();await r.fulfill({response:res,body:(await res.text()).replace('panelOpen=true','panelOpen=false')});});
    await page.goto('http://localhost:8750');
    const tap = name => page.getByRole('button',{name,exact:true}).tap();
    assert.equal(await page.locator('.homeTiles button').count(),12);
    const autopilot=await page.locator('aside').boundingBox();
    assert(autopilot.y+autopilot.height<=768,'Autopilot fits below the GTN on iPad landscape');
    assert.equal(await page.locator('#engineMonitor').count(),0,'The engine monitor has its own page now (automation/test_single_engine.cjs)');
    const icon=await page.request.get('http://localhost:8750/home-icons.webp');
    assert.equal(icon.headers()['content-type'],'image/webp');
    for(const [name,title] of [['Set heading','Selected heading'],['Set selected altitude','Selected altitude'],['Set vertical speed','Vertical speed'],['Set indicated airspeed','Indicated airspeed']]){
      if(['Set vertical speed','Set indicated airspeed'].includes(name))await tap('Pitch wheel references');
      await tap(name);
      assert(await page.getByRole('heading',{name:title,exact:true}).isVisible());
      assert.equal(await page.locator('#apSign').isEnabled(),['Selected altitude','Vertical speed'].includes(title));
      assert(await page.locator('#apApply').isDisabled());
      const field=page.locator('#apValue'),initial=await field.inputValue();
      await tap('Backspace');assert.equal(await field.inputValue(),initial.slice(0,-1));
      await page.locator('#apKeys').getByRole('button',{name:'8',exact:true}).tap();
      await tap('Backspace');assert.equal(await field.inputValue(),initial.slice(0,-1));
      await page.locator('#closeControls').tap();
    }
    await tap('PROC'); await tap('Approach'); await tap('Select Approach');
    await tap('RNAV 04');
    await page.locator('.preview li').first().waitFor();  // the dimmed page behind the list also has a preview canvas
    assert(await page.locator('.preview li').count()>0);
    assert.equal(await page.getByRole('button',{name:'Load Approach',exact:true}).isDisabled(), true);
    await tap('Load Approach & Activate');
    assert.match(await page.locator('article').innerText(), /Vectors to Final/);
    assert.equal(await page.locator('.active').count(), 0);
    await tap('Home'); await tap('PROC'); await tap('Approach'); await tap('Vectors'); await tap('ENLIX');
    await tap('Load Approach');
    assert.match(await page.locator('article').innerText(), /Loaded/);
    assert.equal(await page.locator('.active').count(), 0);
    assert.equal(await page.locator('li').filter({hasText:'CRUSH'}).count(),1);
    await tap('Home'); await tap('PROC'); await tap('Activate Approach');
    assert.match(await page.locator('.active').innerText(), /ENLIX/);
    await tap('Home'); await tap('PROC'); await tap('Approach'); await tap('ENLIX');
    await tap('ESLEK'); await tap('Load Approach & Activate');
    assert.match(await page.locator('.active').innerText(), /ESLEK/);
    await tap('Home'); await tap('Utilities'); await tap('DALT / TAS / Winds');
    const inputs=page.locator('#screen input');
    for (const [index,value] of ['5000','29.92','100','15','90','90','90'].entries()) {
      await inputs.nth(index).fill(value);
    }
    assert.match(await page.locator('article').innerText(),/597[12] ft · TAS 109 kt · Wind from 90° at 19 kt · 19 kt headwind/);
    await tap('Home');await tap('Map');assert(await page.locator('canvas').isVisible());
    assert.deepEqual(await page.locator('#softkeys button:visible').allTextContents(),['Back','MSG','Menu','CDI',await page.locator('#obs').textContent(),'In','Out']);
    const storedOrientation=await page.locator('#orientation small').textContent();
    await tap('Map orientation');
    assert.notEqual(await page.locator('#orientation small').textContent(),storedOrientation);
    await tap('Map orientation');
    await tap('Zoom in');await tap('Zoom out');
    assert.equal(await page.locator('[data-map-slot="0"]').evaluate(e=>getComputedStyle(e).backgroundColor),'rgba(0, 0, 0, 0)');
    await tap('Active flight plan leg');assert(await page.getByRole('heading',{name:'Active Flight Plan'}).isVisible());
    await tap('Back');
    await tap('Menu');await tap('Change User Fields');await page.locator('[data-map-slot="1"]').tap();
    await tap('ETE to Dest · Time enroute to destination');await tap('Done');
    assert.match(await page.locator('[data-map-slot="1"]').innerText(),/ETE to Dest/);
    await page.reload();await tap('Map');
    assert.match(await page.locator('[data-map-slot="1"]').innerText(),/ETE to Dest/);
    await tap('Transponder code and mode');
    assert.equal(await page.locator('#xpdrPanel input,#xpdrPanel textarea,#xpdrPanel [contenteditable]').count(),0);
    assert.deepEqual(await page.locator('#softkeys button:visible').evaluateAll(nodes=>nodes.map(b=>b.id||b.getAttribute('aria-label'))),['back','Messages','xpdrSet']);
    const digits=page.locator('#xpdrKeys button');
    assert.deepEqual(await digits.allTextContents(),Array.from('01234567'));
    for(const d of '0047')await digits.nth(Number(d)).tap();
    assert.equal(await page.locator('#xpdrInput').innerText(),'0047');
    await tap('Backspace');assert.equal(await page.locator('#xpdrInput').innerText(),'004');
    assert(await page.locator('#xpdrSet').isDisabled());
    await tap('VFR');assert.equal(await page.locator('#xpdrInput').innerText(),'1200');
    await tap('Back');assert(await page.locator('#movingMap').isVisible());
    const estimates=await page.evaluate(()=>{
      const a={senseGs:120/1.94384449,utc:86100,gpsFix:'FIX',distance:20,destDistance:120};
      return ['GS','ETE','ETA','ETE to Dest','ETA at Dest'].map(key=>navigationValue(key,a));
    });
    assert.deepEqual(estimates,['120 kt','10m 00s','00:05Z','1h 0m','00:55Z']);
    await tap('Intercom');await tap('Co-Pilot VOL/SQ');await tap('Auto Squelch');
    assert(await page.locator('#icsSq').isEnabled());
    await tap('Passenger VOL/SQ');assert(await page.locator('#icsSq').isDisabled());
    await tap('Back');
    // Open bridge: a keyless request from this machine is accepted (and this unknown action is then rejected as invalid, so nothing reaches the sim).
    assert.equal((await page.request.post('http://localhost:8750/control',{data:{action:'no-such-control'}})).status(),400);
    assert.equal((await page.request.get('http://localhost:8750/mpda-rnp04.pdf')).status(),404);
    await tap('Home');await tap('PROC');await tap('Approach');await tap('Airport · MPDA');
    const search=page.getByRole('textbox',{name:'Airport identifier or name'});
    await search.fill('7S3');await page.getByRole('button',{name:/^7S3 ·/}).tap();
    await page.getByText(/No instrument approaches/).waitFor();
    await tap('Airport · 7S3');await search.fill('MMTO');await page.getByRole('button',{name:/^MMTO ·/}).tap();
    await tap('Select Approach');await tap('RNAV 33');await tap('Vectors');await tap('MUSOS');
    await tap('Load Approach & Activate');assert.match(await page.locator('article').innerText(),/MMTO · RNAV 33/);
    assert.match(await page.locator('.active').innerText(),/MUSOS/);
    await tap('Home');await tap('Charts');assert.equal(await page.getByRole('link',{name:'Open approach plate'}).count(),0);
    // The native GPS can report its new waypoint one poll before the bridge's leg index.
    const mmho={...(await (await page.request.get('http://localhost:8750/cockpit')).json()),
      airport:'MMHO',procedure:'D05-Y',transition:'Vectors',legIndex:1,gpsFix:'MA05'};
    await page.route('**/cockpit',route=>route.fulfill({json:mmho}));
    await page.goto('http://localhost:8750/#key=regression');
    await page.reload();
    await tap('Flight Plan');
    await page.locator('li.active').filter({hasText:'MA05'}).waitFor();
    Object.assign(mmho,{airport:'KJFK',procedure:'I04R',legIndex:0,gpsFix:'EBBEE'});
    await page.reload();await tap('Flight Plan');
    await page.getByText('Heading to intercept',{exact:true}).first().waitFor();
    // COM tuning pages with a mocked cockpit and control channel: nothing reaches the simulator.
    await page.unroute('**/cockpit');
    const radios={...mmho,com1_active_khz:118700,com1_standby_khz:121700,nav1_active_khz:114300,nav1_standby_khz:114300};
    const sent=[];
    await page.route('**/cockpit',route=>route.fulfill({json:radios}));
    await page.route('**/position',route=>route.fulfill({json:{lat:8.389,lon:-82.436,heading:0,feet:30}}));
    await page.route('**/control',route=>{sent.push(JSON.parse(route.request().postData()));route.fulfill({json:{}});});
    await page.reload();
    const radioKey=d=>page.locator('.pad .keys').getByRole('button',{name:d,exact:true});
    await tap('COM1 standby frequency');
    assert.equal(await page.locator('#radioFreq').inputValue(),'121.700');
    await tap('Find');await page.getByRole('tab',{name:'Nearest'}).tap();
    const nearest=page.locator('.findRow').filter({hasText:'MPDA'}).getByRole('button');
    await nearest.waitFor();await page.waitForFunction(()=>/Multiple/.test(document.querySelector('.findRow button').textContent));
    await nearest.tap();
    await page.locator('.freqPair').filter({hasText:'MALEK TWR'}).getByRole('button',{name:'118.700'}).tap();
    assert.equal(await page.locator('#radioFreq').inputValue(),'118.700');
    await tap('Enter');await page.waitForFunction(()=>document.querySelector('.homeTiles'));
    assert.deepEqual(sent.pop(),{action:'com1_standby_khz',value:118700});
    await tap('COM1 standby frequency');await tap('Find');await page.getByRole('tab',{name:'Recent'}).tap();
    await page.locator('.comList').getByRole('button',{name:'118.700'}).tap();
    await tap('XFER');await page.waitForFunction(()=>document.querySelector('.homeTiles'));
    assert.deepEqual(sent.pop(),{action:'transfer_com1',value:118700});
    await tap('COM1 standby frequency');for(const d of '1215')await radioKey(d).tap();
    assert.equal(await page.locator('#radioFreq').inputValue(),'121.5');
    await tap('Enter');await page.waitForFunction(()=>document.querySelector('.homeTiles'));
    assert.deepEqual(sent.pop(),{action:'com1_standby_khz',value:121500});
    await tap('COM1 standby frequency');for(const d of '99')await radioKey(d).tap();
    await tap('Enter');assert.match(await page.locator('.pad .hint').innerText(),/valid channel/);assert.equal(sent.length,0);
    await tap('Home');
    // Waypoint Info: the Airport tile shows the nearest airport; a COM frequency on the Frequencies tab loads COM1 standby.
    await tap('Waypoint Info');await tap('Airport');
    await page.waitForFunction(()=>/MPDA/.test(document.querySelector('.wpId')?.textContent));
    assert.equal(await page.getByRole('button',{name:/Activate Direct-To/}).count(),0);
    await tap('Frequencies');
    await page.locator('.freqPair').filter({hasText:'Malek Tower'}).first().getByRole('button',{name:'118.70'}).tap();
    assert.deepEqual(sent.pop(),{action:'com1_standby_khz',value:118700});
    await tap('Home');
    // Digits-only entry: implied leading 1, fixed decimal point, 25 kHz completion, NAV two decimals, Backspace, invalid entries.
    const enter=async(label,digits,shown,expected)=>{
      await tap(label);for(const d of digits)await radioKey(d).tap();
      if(shown!==undefined)assert.equal(await page.locator('#radioFreq').inputValue(),shown);
      await tap('Enter');
      if(expected===undefined){assert.match(await page.locator('.pad .hint').innerText(),/valid channel/);assert.equal(sent.length,0);await tap('Home');return;}
      await page.waitForFunction(()=>document.querySelector('.homeTiles'));
      assert.deepEqual(sent.pop(),expected);
    };
    await enter('COM1 standby frequency','215','121.5',{action:'com1_standby_khz',value:121500});
    await enter('COM1 standby frequency','12152','121.52',{action:'com1_standby_khz',value:121525});
    await enter('COM1 standby frequency','12157','121.57',{action:'com1_standby_khz',value:121575});
    await enter('COM1 standby frequency','121',undefined,{action:'com1_standby_khz',value:121000});
    await enter('NAV1 standby frequency','1143','114.3',{action:'nav1_standby_khz',value:114300});
    await enter('NAV1 standby frequency','11435','114.35',{action:'nav1_standby_khz',value:114350});
    await enter('COM1 standby frequency','137','137');
    await tap('COM1 standby frequency');for(const d of '1219')await radioKey(d).tap();
    assert.equal(await page.locator('.pad .shown').innerText(),'121.9__');
    await page.getByRole('button',{name:'Backspace'}).tap();assert.equal(await page.locator('#radioFreq').inputValue(),'121');
    await radioKey('5').tap();assert.equal(await page.locator('#radioFreq').inputValue(),'121.5');
    await tap('Enter');await page.waitForFunction(()=>document.querySelector('.homeTiles'));
    assert.deepEqual(sent.pop(),{action:'com1_standby_khz',value:121500});
    // The active half of the COM window flip-flops active and standby.
    await page.getByRole('button',{name:'COM1 active frequency, transfer'}).tap();
    await page.waitForFunction(()=>true);await page.waitForTimeout(300);
    assert.deepEqual(sent.pop(),{action:'swap_com1'});
    // Strip label: MPDA shares 118.700 but is ~180 NM from the aircraft near Tocumen, so no facility is named.
    const comLabel=()=>page.locator('[data-active="com1"] em.ident').innerText();
    await page.waitForFunction(()=>/MPDA/.test(document.querySelector('[data-active="com1"] em.ident')?.textContent||''));
    await page.unroute('**/position');await page.route('**/position',route=>route.fulfill({json:{lat:9.07,lon:-79.38,heading:0,feet:30}}));
    await page.waitForFunction(()=>document.querySelector('[data-active="com1"] em.ident')?.textContent==='');
    assert.equal(await comLabel(),'');
    // GFC 500 LVL / TRK / YD keys: post their action and show the mocked status.
    Object.assign(radios,{LVL:0,TRK:1,YD:2});sent.length=0;
    await page.reload();
    for(const k of ['LVL','TRK','YD']){
      const key=page.locator(`.gmc [data-mode="${k}"]`);
      await page.waitForFunction(k=>!document.querySelector(`.gmc [data-mode="${k}"]`).disabled,k);
      await key.tap();assert.deepEqual(sent.pop(),{action:k});
    }
    assert.equal(await page.locator('.gmc [data-mode="LVL"]').getAttribute('data-status'),'');
    assert.equal(await page.locator('.gmc [data-mode="TRK"]').getAttribute('data-status'),'Active');
    assert.equal(await page.locator('.gmc [data-mode="YD"]').getAttribute('data-status'),'Active');
    console.log('COM tuning, Find lists, recent frequencies and transfer passed.');
    console.log('Winds reference case, regional map, independent seat squelch, chart and pairing passed.');
    console.log('Both MPDA transitions, load, and both activation paths passed.');
  } finally {await browser.close();}
})().catch(error => {console.error(error);process.exitCode = 1;});
