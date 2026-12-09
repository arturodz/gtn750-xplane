// GTN 750 functions this panel does not provide are grayed out, and a touch says so instead of doing nothing.
// Read only; runs against the plugin in X-Plane or its test server (a C172 on port 8750).
const assert = require('node:assert/strict');
const {chromium} = require('playwright-core');
(async () => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? {executablePath:process.env.CHROME_PATH} : {channel:'chrome'});
  try {
    const page = await browser.newPage({viewport:{width:1280,height:800},hasTouch:true});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    // Unavailable keys are aria-disabled, so Playwright's actionability check would wait on them: tap through the DOM.
    const tapNa = selector => page.locator(selector).evaluate(b => b.click());
    const tap = name => page.getByRole('button',{name,exact:true}).tap();
    const marked = selector => page.locator(selector+'.na').evaluateAll(list => list.map(b => b.dataset.na));
    await page.goto('http://localhost:8750/');
    await page.locator('.homeTiles button').first().waitFor();
    assert.deepEqual(await marked('.homeTiles button'), ['Services']);
    // Gray, dimmed, and explained on touch; the page does not change.
    const look = await page.locator('.homeTiles button.na').first().evaluate(b => ({opacity:+getComputedStyle(b).opacity, aria:b.getAttribute('aria-disabled')}));
    assert(look.opacity < .6 && look.aria === 'true', JSON.stringify(look));
    await tapNa('.homeTiles button[data-na="Services"]');
    assert.equal(await page.locator('#feedback').innerText(), 'Services is not available in this panel.');
    assert.equal(await page.locator('#title').innerText(), 'Home');
    await tapNa('#msgKey');
    assert.equal(await page.locator('#feedback').innerText(), 'Messages is not available in this panel.');
    // Working tiles stay as they were.
    await tap('Utilities');
    assert.deepEqual(await page.locator('.utilTiles button:not(.na)').allInnerTexts(), ['Fuel Planning','DALT / TAS / Winds','Flight Timers']);
    assert.equal(await page.locator('.utilTiles button.na').count(), 7);
    await tap('Home'); await tap('Nearest');
    assert.deepEqual(await marked('.wpTile'), ['Nearest VRP','Nearest User Waypoint','Nearest Airspace','Nearest ARTCC','Nearest FSS','Nearest WX FREQ']);
    await tap('Home'); await tap('Waypoint Info');
    assert.deepEqual(await marked('.wpTile'), ['VRP','User Waypoint','Create Waypoint','Import Waypoints']);
    await page.locator('#audioBtn').click();
    assert.deepEqual(await marked('.audioPage button'), ['Split Mode','Playback Controls','Cabin Speaker','Speaker Volume','3D Audio','Passenger Address']);
    assert.equal(await page.locator('.audioPage [data-audio].na').count(), 0);
    assert.deepEqual(errors, []);
    console.log('Unavailable GTN functions: grayed out and explained on touch.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });
