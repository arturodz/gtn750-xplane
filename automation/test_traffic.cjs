// Traffic page and map overlay, on the plugin's test server (a C172 on port 8750). The test server puts
// five aircraft in X-Plane's TCAS table: N512TA 0.8 NM away and 300 ft above, descending towards us (a traffic
// advisory), CMP231 3.6 NM and 800 ft below, HP1234 9 NM and 2,500 ft above, TAE77 18 NM and 6,400 ft above,
// and N88GD parked on the ground. Read only.
const assert = require('node:assert/strict');
const {chromium} = require('playwright-core');
const base = 'http://localhost:8750';
(async () => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? {executablePath:process.env.CHROME_PATH} : {channel:'chrome'});
  try {
    const page = await browser.newPage({viewport:{width:1280,height:800},hasTouch:true});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));

    // The plugin's answer.
    const data = await (await fetch(base + '/traffic')).json();
    assert.equal(data.available, true);
    assert.deepEqual(data.targets.map(t => t.id), ['N512TA','CMP231','HP1234','TAE77','N88GD']);
    const ta = data.targets[0];
    assert.equal(ta.type, 'C172');
    assert(Math.abs(ta.distance - .8) < .02 && Math.abs(ta.bearing - 40) < .5, JSON.stringify(ta));
    assert.equal(ta.relAlt, 300); assert.equal(ta.vs, -700); assert.equal(ta.gs, 110); assert.equal(ta.onGround, false);
    assert.equal(data.targets[4].onGround, true);
    assert.equal(data.altitude, 3000);

    const tap = name => page.getByRole('button',{name,exact:true}).tap();
    const listed = async () => (await page.locator('#trafficList').textContent()).split('; ').map(s => s.split(' ')[0]);
    // Yellow pixels on a canvas: the traffic advisory symbol (and the TRAFFIC annunciation on the traffic page).
    const yellow = selector => page.locator(selector).evaluate(c => {
      const {data} = c.getContext('2d').getImageData(0, 0, c.width, c.height);
      let n = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i] > 230 && data[i+1] > 180 && data[i+1] < 225 && data[i+2] < 60) n++;
      return n;
    });

    await page.goto(base + '/');
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.locator('.homeTiles button').first().waitFor();
    assert.equal(await page.locator('.homeTiles button[data-na="Traffic"]').count(), 0, 'Traffic is no longer grayed out');
    await tap('Traffic');
    assert.equal(await page.locator('#title').innerText(), 'Traffic');
    await page.waitForFunction(() => document.getElementById('trafficList')?.textContent.startsWith('N512TA'));
    // Normal altitude filter (±2,700 ft): the advisory first, the far climber left out, the parked plane hidden.
    assert.deepEqual(await listed(), ['N512TA','CMP231','HP1234']);
    assert.match(await page.locator('#trafficList').textContent(), /^N512TA traffic advisory, 0\.8 NM, \+300 ft/);
    assert(await yellow('#trafficView') > 200, 'traffic advisory drawn');
    assert(await page.locator('#rangeIn').isVisible() && await page.locator('#rangeOut').isVisible());

    // The altitude filter steps Normal → Above → Below → Unrestricted.
    const filter = page.locator('#trafficFilter');
    assert.equal(await filter.getAttribute('aria-label'), 'Altitude filter: Normal');
    await filter.tap();
    assert.equal(await filter.getAttribute('aria-label'), 'Altitude filter: Above');
    assert.deepEqual(await listed(), ['N512TA','CMP231','HP1234','TAE77']);
    await filter.tap();
    assert.equal(await filter.getAttribute('aria-label'), 'Altitude filter: Below');
    assert.deepEqual(await listed(), ['N512TA','CMP231','HP1234']);
    await filter.tap(); await filter.tap();
    assert.equal(await filter.getAttribute('aria-label'), 'Altitude filter: Normal');

    // In / Out step through the ranges and are remembered.
    await page.locator('#rangeOut').tap();
    assert.equal(await page.evaluate(() => localStorage.getItem('gtnTrafficRange')), '2');
    await page.locator('#rangeIn').tap(); await page.locator('#rangeIn').tap();
    assert.equal(await page.evaluate(() => localStorage.getItem('gtnTrafficRange')), '0');

    // The moving map shows the same traffic; Map Menu turns the overlay off.
    await tap('Home'); await tap('Map');
    await page.waitForTimeout(1500);
    assert(await yellow('#movingMap') > 50, 'traffic advisory on the map');
    await page.locator('#mapMenuKey').tap();
    await tap('Traffic · On');
    assert.equal(await page.getByRole('button',{name:'Traffic · Off',exact:true}).count(), 1);
    await page.locator('#back').tap();
    await page.waitForTimeout(800);
    assert.equal(await yellow('#movingMap'), 0, 'traffic overlay off');
    assert.equal(await page.evaluate(() => localStorage.getItem('gtnMapTraffic')), 'off');

    assert.deepEqual(errors, []);
    console.log('Traffic page and map overlay: targets, symbols, altitude filter and ranges.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });
