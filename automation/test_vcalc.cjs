// Utilities › VCALC on the plugin's test server (port 8750). The test server has no flight plan, so the page is first
// checked without one; then the browser is handed a two-waypoint plan (BOXER, then MPDA 15.0 NM on) and an aircraft
// 10 NM from BOXER at 6,500 ft and 120 kt. MPDA's field elevation, 89 ft, comes with the plan as the plugin sends it.
const assert = require('node:assert/strict');
const {chromium} = require('playwright-core');
(async () => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? {executablePath:process.env.CHROME_PATH} : {channel:'chrome'});
  try {
    const page = await browser.newPage({viewport:{width:1280,height:800},hasTouch:true});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const tap = name => page.getByRole('button',{name,exact:true}).tap();
    const key = name => page.getByRole('button',{name,exact:true}).locator('span');
    const status = () => page.locator('.vcalcStatus b');
    const until = async (locator, expected) => {
      for (let i = 0; i < 30 && await locator.innerText() !== expected; i++) await page.waitForTimeout(200);
      assert.equal(await locator.innerText(), expected);
    };
    const result = name => page.locator('.utilRes').filter({has:page.locator('small',{hasText:name})}).locator('b');
    const type = async (...digits) => { for (const d of digits) await tap(d); await page.locator('#pageKey').tap(); };
    await page.goto('http://localhost:8750/');
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await tap('Utilities');
    await tap('VCALC');
    assert.equal(await page.locator('#title').innerText(), 'Utilities – VCALC');
    // Defaults, and nothing to plan without an active flight plan.
    assert.equal(await key('Target ALT').innerText(), '1,000 FT');
    assert.equal(await key('Altitude Type').innerText(), 'Above WPT');
    assert.equal(await key('VS Profile').innerText(), '-500 FPM');
    assert.equal(await key('Offset').innerText(), '0.0 NM');
    assert.equal(await key('Before / After').innerText(), 'Before');
    assert.equal(await key('Target Waypoint').innerText(), '_____');
    assert.equal(await page.getByRole('button',{name:'Display Messages'}).getAttribute('aria-pressed'), 'true');
    await until(status(), 'No active flight plan');
    assert.equal(await result('VS Required').innerText(), '____');

    // A flight plan and an aircraft descending towards it.
    const plane = {gpsFix:'BOXER', distance:10, senseAlt:6500, senseGs:120/1.94384449, procedure:''};
    const plan = {revision:'vcalc-test', fields:{ADES:'MPDA', CYCLE:'2406'},
      enroute:[{id:'BOXER',kind:11,via:'DRCT',lat:8.141,lon:-82.435},{id:'MPDA',kind:1,via:'ADES',lat:8.391,lon:-82.435}],
      legs:[{segment:0,index:0,id:'BOXER',alt:0,lat:8.141,lon:-82.435},{segment:0,index:1,id:'MPDA',alt:0,lat:8.391,lon:-82.435}],
      elevations:{MPDA:89}};
    await page.route('**/cockpit', async route => {
      try { const response = await route.fetch(); await route.fulfill({response, json:{...await response.json(), ...plane}}); } catch {}
    });
    await page.route(/\/route(\?.*)?$/, route => route.fulfill({json:plan}));
    // To 1,000 ft above MPDA (1,089 ft MSL) at 500 fpm: 21.6 NM of descent out of 25.0 NM, so 3.4 NM (1:41) to the top of descent.
    await until(key('Target Waypoint'), 'MPDA');
    await until(status(), 'Time to TOD');
    assert.match(await page.locator('.vcalcStatus span').innerText(), /^0:01:4[01]$/);
    assert.equal(await result('VS Required').innerText(), '-433');
    assert.equal(await result('Distance to Target').innerText(), '25.0');
    // MSL: to 1,000 ft MSL.
    await tap('Altitude Type');
    assert.equal(await key('Altitude Type').innerText(), 'MSL');
    await until(result('VS Required'), '-440');
    await tap('Altitude Type');
    // "After" is not offered for the last waypoint of the plan.
    assert.equal(await page.getByRole('button',{name:'Before / After'}).isDisabled(), true);
    // 2 NM before MPDA: 41 s to the top of descent, which brings the message.
    await tap('Offset'); await type('2');
    assert.equal(await key('Offset').innerText(), '2.0 NM');
    await until(result('Distance to Target'), '23.0');
    assert.equal(await result('VS Required').innerText(), '-470');
    await page.waitForFunction(() => document.getElementById('feedback').textContent === 'VCALC: Approaching top of descent.', null, {timeout:5000});
    // At 300 fpm the descent should already have started.
    await tap('VS Profile'); await type('3', '0', '0');
    assert.equal(await key('VS Profile').innerText(), '-300 FPM');
    await until(status(), 'Descend to target');
    assert.equal(await page.locator('.vcalcStatus span').innerText(), '');
    // Almost down: less than a minute at the profile's vertical speed from the target altitude.
    plane.senseAlt = 1350;
    await page.waitForFunction(() => document.getElementById('feedback').textContent === 'VCALC: Approaching target altitude.', null, {timeout:5000});
    plane.senseAlt = 1100;
    await until(status(), 'At target altitude');
    plane.senseAlt = 6500;
    // BOXER as the target: not an airport, so MSL only; After is offered.
    await tap('Target Waypoint');
    await page.getByRole('button',{name:/^BOXER/}).tap();
    assert.equal(await key('Target Waypoint').innerText(), 'BOXER');
    assert.equal(await key('Altitude Type').innerText(), 'MSL');
    assert.equal(await page.getByRole('button',{name:'Altitude Type'}).isDisabled(), true);
    await tap('Before / After');
    assert.equal(await key('Before / After').innerText(), 'After');
    await until(result('Distance to Target'), '12.0');
    await until(status(), 'Descend to target');
    // Too slow for a profile.
    plane.senseGs = 30/1.94384449;
    await until(status(), 'Ground speed below 35 kt');
    plane.senseGs = 120/1.94384449;
    // Settings survive a reload; Restore Defaults keeps the target waypoint.
    await page.reload();
    await tap('Utilities'); await tap('VCALC');
    assert.equal(await key('VS Profile').innerText(), '-300 FPM');
    await until(key('Target Waypoint'), 'BOXER');
    await tap('Restore Defaults');
    assert.equal(await key('VS Profile').innerText(), '-500 FPM');
    assert.equal(await key('Offset').innerText(), '0.0 NM');
    assert.equal(await key('Target Waypoint').innerText(), 'BOXER');
    // Display Messages off: no message at the top of descent.
    await tap('Display Messages');
    assert.equal(await page.getByRole('button',{name:'Display Messages'}).getAttribute('aria-pressed'), 'false');
    // The arithmetic without the page: 30 NM out at 9,000 ft and 150 kt to 3,000 ft MSL at 1,000 fpm.
    assert.deepEqual(await page.evaluate(() => {
      const r = vcalcResult({alt:3000, type:'MSL', vs:1000, offset:0, after:false, target:'X'},
        {gpsFix:'X', distance:30, lat:0, lon:0, senseAlt:9000, senseGs:150/1.94384449, procedure:''},
        {legs:[{segment:0, index:0, id:'X', lat:0, lon:.5}]});
      return {status:r.status, toTod:+r.toTod.toFixed(3), timeToTod:Math.round(r.timeToTod), vsRequired:Math.round(r.vsRequired)};
    }), {status:'Time to TOD', toTod:15, timeToTod:360, vsRequired:-500});
    assert.deepEqual(errors, []);
    console.log('Utilities: VCALC works on the test server.');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exit(1); });
