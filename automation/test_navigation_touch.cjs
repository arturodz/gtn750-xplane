// Read the live database and exercise the editing UI without transmitting flight controls.
const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const p=await browser.newPage({hasTouch:true,viewport:{width:1024,height:768}});
    // Tests never reach the simulator: refuse control writes unless a later route in the test handles them.
    await p.route('**/control',r=>r.fulfill({status:403}));
    const errors=[];p.on('pageerror',e=>errors.push(e.message));
    const native={revision:'fixture',fields:{ADEP:'MMTO',ADES:'MPDA'},enroute:[
      {id:'MMTO',kind:1,lat:19.337,lon:-99.566,via:'ADEP'},
      {id:'TLC',kind:3,lat:19.350,lon:-99.560,via:'DRCT'},
      {id:'MEX',kind:3,lat:19.438,lon:-99.071,via:'DRCT'},
      {id:'MPDA',kind:1,lat:8.389,lon:-82.436,via:'ADES'}]};
    native.legs=native.enroute.map((r,index)=>({...r,index,segment:0,alt:0}));
    await p.route(/\/route\??$/,r=>r.fulfill({json:native}));
    const actual=await (await p.request.get('http://localhost:8750/cockpit')).json();
    await p.route('**/cockpit',r=>r.fulfill({json:{...actual,procedure:'',gpsFix:'TLC',airport:'MPDA'}}));
    let sent;const log=[];
    await p.route('**/control',r=>{sent=r.request().postDataJSON();log.push(sent);return r.fulfill({status:204});});
    const tap=name=>p.getByRole('button',{name,exact:true}).tap();
    // The aircraft is placed at Tocumen (MPTO), an airport with procedures, so Nearest does not depend on where the simulator is.
    await p.route('**/position',r=>r.fulfill({json:{lat:9.0713,lon:-79.3835,heading:90,feet:100}}));
    await p.goto('http://localhost:8750/#key=touch-test');
    await p.waitForFunction(()=>flightRoute?.revision==='fixture');
    const vnav=p.getByRole('button',{name:'VNAV',exact:true});
    await vnav.tap();
    await p.waitForFunction(()=>!sending);
    assert.equal(sent.action,'VNAV');
    await tap('Flight Plan');await p.locator('.flightRows button').filter({hasText:'TLC'}).tap();
    const options=p.getByRole('region',{name:'Waypoint Options'});
    assert(await p.getByRole('heading',{name:'Active Flight Plan',exact:true}).isVisible());
    await options.evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)));
    const before=await options.getByRole('button',{name:'Insert Before'}).boundingBox();
    const after=await options.getByRole('button',{name:'Insert After'}).boundingBox();
    const selected=await p.locator('.flightRows button[aria-expanded=true]').boundingBox();
    assert(before.x>selected.x && before.x<selected.x+selected.width && before.y===after.y);
    await tap('Back');await options.waitFor({state:'detached'});
    await p.locator('.flightRows button').filter({hasText:'TLC'}).tap();
    await tap('Move Down');await p.waitForFunction(()=>page==='Active Flight Plan');
    assert.equal(sent.op,'move');assert.equal(sent.step,1);assert.equal(sent.index,1);
    await p.locator('.flightRows button').filter({hasText:'TLC'}).tap();await tap('Insert After');
    await p.getByRole('textbox').fill('8.7,-82.1');await p.locator('.navResults button').first().tap();
    await p.waitForFunction(()=>page==='Active Flight Plan');assert.equal(sent.point.lat,8.7);assert.equal(sent.index,2);
    // Nearest menu, then the Airport list: the nearest airport is first; its row opens Waypoint Info, not a Direct-To page.
    await tap('Home');await tap('Nearest');
    assert.deepEqual(await p.locator('.wpTile:not(.na)').allInnerTexts(),['Airport','Intersection','VOR','NDB']);assert.equal(await p.locator('.wpTile.na').count(),6);
    await tap('Airport');await p.locator('.nearRow').first().waitFor();
    assert.match(await p.locator('.nearHead').innerText(),/Airport\s+Bearing\s+Distance\s+APPR \/ RWY/);
    assert.match(await p.locator('.nearRow').first().innerText(),/MPTO[\s\S]*(ILS|LOC|RNAV|VOR|NDB|VFR)[\s\S]*FT/);
    // Rows are kept when the aircraft moves a little (no flicker), and the list stays sorted by distance.
    const kept=await p.evaluate(()=>{const row=document.querySelector('.nearRow');refreshNearest({lat:positionFix.lat+.001,lon:positionFix.lon,heading:0});return row===document.querySelector('.nearRow');});
    assert(kept);
    await p.locator('.nearRow .nearKey').first().tap();await p.waitForFunction(()=>page==='Waypoint Info – Airport');
    assert.match(await p.locator('.wpId').innerText(),/MPTO/);assert.match(await p.locator('.wpPos').innerText(),/N 09°04\.\d\d'\s+W079°/);
    assert.equal(await p.getByRole('button',{name:/Activate Direct-To/}).count(),0);
    // Procedures tab lists the airport's approaches (and departures and arrivals); one opens PROC preselected.
    await tap('Procedures');await p.locator('.wpProc').first().waitFor();
    assert(await p.locator('.wpProc').filter({hasText:'Approach'}).filter({hasText:/ILS 03R/}).count()>0);
    await p.locator('.wpProc').filter({hasText:/ILS 03R$/}).first().tap();
    await p.waitForFunction(()=>page==='Procedures – Approach'&&approach==='ILS 03R'&&data.airport==='MPTO');
    await tap('Back');await p.waitForFunction(()=>page==='Waypoint Info – Airport');
    await tap('Procedures');await p.locator('.wpProc').filter({hasText:'Departure'}).first().tap();
    await p.waitForFunction(()=>page==='Departure'&&terminalForm.airport==='MPTO'&&terminalForm.name);await tap('Cancel');
    // The bezel Direct-To key opens Direct-To with this waypoint chosen; Activate sends the direct-to.
    await p.locator('#dto').tap();await p.waitForFunction(()=>page==='Direct-To');
    assert.match(await p.locator('.dtoId').innerText(),/MPTO/);
    await tap('Activate');await p.waitForFunction(()=>page==='Map');assert.equal(sent.op,'direct');assert.equal(sent.point.id,'MPTO');assert.equal(sent.point.kind,1);
    // Nearest VOR: the frequency key loads NAV1 standby.
    await tap('Home');await tap('Nearest');await tap('VOR');await p.locator('.nfreq').first().waitFor();
    const khz=await p.evaluate(()=>nearState.rows[0].freq);await p.locator('.nfreq').first().tap();
    await p.waitForFunction(()=>!sending);assert.equal(sent.action,'nav1_standby_khz');assert.equal(sent.value,khz);
    // Waypoint Info menu: a VOR shows its frequency key and the identifier key opens the keypad.
    await tap('Home');await tap('Waypoint Info');await tap('VOR');await p.waitForFunction(()=>page==='Waypoint Info – VOR'&&/\d{3}\.\d\d/.test(document.querySelector('.wpFreq')?.textContent));
    await tap('Waypoint Identifier');await p.waitForFunction(()=>page==='Find Waypoint');await tap('Back');
    // Direct-To page: active fix by default, Cancel, FPL tab, then a coordinate pair typed on the GTN keypad.
    await tap('Home');await tap('Direct-To');
    assert.match(await p.locator('.dtoId').innerText(),/TLC/);
    assert(await p.getByRole('button',{name:'SAR',exact:true}).isDisabled());assert(await p.getByRole('button',{name:'Hold',exact:true}).isEnabled());
    await tap('Cancel');await p.waitForFunction(()=>page==='Home');
    await tap('Direct-To');await p.getByRole('tab',{name:'FPL'}).tap();await p.locator('.dtoLeg').filter({hasText:'MEX'}).tap();
    assert.match(await p.locator('.dtoId').innerText(),/MEX/);
    await tap('Activate');await p.waitForFunction(()=>page==='Map');assert.equal(sent.op,'to-leg');assert.equal(sent.index,2);
    await tap('Direct-To');await tap('Waypoint Identifier');
    assert.equal(await p.getByRole('textbox').getAttribute('inputmode'),'none');
    for(const c of '8.7,-82.1')await p.locator('.pad .keys button').getByText(c,{exact:true}).tap();
    assert.equal(await p.getByRole('textbox').inputValue(),'8.7,-82.1');
    await p.locator('.fast b').filter({hasText:'USER'}).waitFor();await tap('Enter');
    await p.waitForFunction(()=>page==='Direct-To'&&directTo.point.kind===28);await tap('Activate');
    await p.waitForFunction(()=>page==='Map');assert.equal(sent.op,'direct');assert.equal(sent.point.lat,8.7);
    await tap('Home');await tap('PROC');await tap('Departure');
    await tap('Departure');await tap('KEBS3A');await tap('Load Departure');
    await p.waitForFunction(()=>page==='Active Flight Plan');assert.equal(sent.runway,'RW33');
    await tap('Home');await tap('PROC');await tap('Arrival');await tap('Airport · MPDA');
    await p.getByRole('textbox').fill('KJFK');await p.locator('.navResults button').filter({hasText:'KJFK'}).first().tap();
    await tap('Arrival');await tap('CAMRN5');await tap('Runway');await tap('RW04R');await tap('Load Arrival');
    await p.waitForFunction(()=>page==='Active Flight Plan');assert.equal(sent.op,'STAR');assert.equal(sent.airportPoint.id,'KJFK');
    await tap('Home');await tap('PROC');await tap('Approach');await p.getByRole('button',{name:/^Airport · /}).tap();
    await p.getByRole('textbox').fill('MPBO');await p.getByRole('button',{name:/^MPBO · /}).tap();
    await tap('Select Approach');await tap('RNAV 27');await tap('Vectors');await tap('ESIPI');
    assert(await p.getByRole('button',{name:'Set Destination to MPBO'}).isEnabled());
    assert(await p.getByRole('button',{name:'Load Approach & Activate'}).isDisabled());
    await tap('Home');await tap('Terrain');await p.waitForFunction(()=>el('terrainView')&&terrainCache.size>0);
    await p.route(/\/airways\?/,r=>r.fulfill({json:new URL(r.request().url()).searchParams.get('airway')?['MEX:MM:3','XYZ:MM:3']:['V18','V3']}));
    // Load Airway picks the airway and exit from list pages.
    await tap('Home');await tap('Flight Plan');await p.locator('.flightRows button').filter({hasText:'TLC'}).first().tap();await tap('Load Airway');
    await p.waitForFunction(()=>airwayForm.exit);await tap('Airway');await tap('V18');await p.waitForFunction(()=>airwayForm.name==='V18'&&airwayForm.exit);
    await tap('Load Airway');await p.waitForFunction(()=>page==='Active Flight Plan');assert.equal(sent.op,'airway');assert.equal(sent.airway,'V18');assert(sent.exit);
    // Direct-To with a course: the direct-to, then OBS on, then the OBS course.
    await tap('Home');await tap('Direct-To');await tap('Course To');
    for(const c of '250')await p.locator('.pad .keys button').getByText(c,{exact:true}).tap();
    await tap('Enter');await p.waitForFunction(()=>page==='Direct-To');await tap('Activate');await p.waitForFunction(()=>page==='Map');
    assert.deepEqual(log.slice(-3).map(m=>m.action),['route','gps-obs','gps_obs']);assert.equal(log.at(-1).value,250);
    // Hold at Waypoint sends the racetrack request with inbound magnetic course, turn, minutes and speed.
    await tap('Home');await tap('Direct-To');await tap('Hold');await tap('Course');
    for(const c of '090')await p.locator('.pad .keys button').getByText(c,{exact:true}).tap();
    await tap('Enter');await tap('Direction');await tap('Turn');await tap('Load Hold');await p.waitForFunction(()=>page==='Active Flight Plan');
    assert.equal(sent.op,'hold');assert.equal(sent.course,270);assert.equal(sent.turn,'L');assert.equal(sent.minutes,1);assert.equal(sent.point.id,'TLC');assert(Number.isInteger(sent.kt));
    // The racetrack waypoints collapse into one row with Remove Hold.
    const holdIds=['A','B','C','D','E','F','G','H'].map(c=>'H01'+c);
    native.legs.splice(2,0,...holdIds.map(id=>({id,lat:19.4,lon:-99.5,alt:0,segment:0,index:9})));native.revision='holds';
    await p.waitForFunction(()=>flightRoute.revision==='holds');await tap('Home');await tap('Flight Plan');
    assert.equal(await p.locator('.flightRows button').filter({hasText:'Hold at TLC'}).count(),1);assert.equal(await p.locator('.flightRows button').filter({hasText:'H01'}).count(),0);
    await p.locator('.flightRows button').filter({hasText:'Hold at TLC'}).tap();await tap('Remove Hold');assert.equal(sent.op,'remove-hold');
    assert.deepEqual(errors,[]);console.log('Touch navigation passed: route editing, nearest, Direct-To, SID, STAR, approach selection and Terrain.');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
