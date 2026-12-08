// Nearest > Airspace: the airspaces around the aircraft from X-Plane's OpenAir files, alerts first.
// Read only; runs against the plugin's test server (a C172 parked near David, Panama, on port 8750), whose
// sample X-Plane folder has made-up airspaces in Resources/default data/airspaces/fixture.txt.
const assert = require('node:assert/strict');
const {chromium} = require('playwright-core');
(async () => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? {executablePath:process.env.CHROME_PATH} : {channel:'chrome'});
  try {
    const page = await browser.newPage({viewport:{width:1280,height:800},hasTouch:true});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const tap = name => page.getByRole('button',{name,exact:true}).tap();
    await page.goto('http://localhost:8750/');
    await page.locator('.homeTiles button').first().waitFor();
    await tap('Nearest');
    assert.equal(await page.locator('.wpTile[aria-label="Airspace"]').evaluate(b => b.classList.contains('na')), false);
    await tap('Airspace');
    assert.equal(await page.locator('#title').innerText(), 'Nearest Airspace');
    const rows = page.locator('.nearBox.kA .nearRow');
    await rows.first().waitFor();
    assert.deepEqual(await page.locator('.nearBox.kA .nearHead span').allInnerTexts(), ['Airspace','Status','Altitude','Distance']);
    const cells = async i => rows.nth(i).evaluate(r => [...r.children].map(c => c.innerText.replace(/\s+/g,' ').trim()));
    // Inside the TMA, shown as an alert; the CTR next door is below the aircraft; the far one is not listed.
    assert.deepEqual(await cells(0), ['DAVID TMA (TEST) Class C 120.300','Inside','FL195 1500 MSL','0.0NM']);
    assert.equal(await rows.nth(0).locator('.airStatus.alert').count(), 1);
    assert.deepEqual(await cells(1), ['DAVID CTR (TEST) Class D 118.700','Above','2500 MSL SFC','↑ 1.7NM']);
    const names = await rows.locator('.airName b').allInnerTexts();
    assert.equal(names.length, 5);
    assert(!names.includes('FAR AWAY (TEST)'));
    // The rest by distance; nothing spills out of a row.
    const spill = await rows.evaluateAll(list => list.filter(r => r.scrollWidth > r.clientWidth + 1 || r.scrollHeight > r.clientHeight + 1).length);
    assert.equal(spill, 0);
    // Back to the menu, and the other nearest lists still work.
    await tap('Back'); await tap('VOR');
    await page.locator('.nearBox.k3 .nearRow').first().waitFor();
    assert.deepEqual(errors, []);
    console.log('Nearest Airspace: listed from the OpenAir files, alerts first.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });
