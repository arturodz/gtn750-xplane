// Utilities › Flight Timers and Fuel Planning on the plugin's test server (a C172 in flight at 110 kt, port 8750):
// the stub reports 1,500 s since the flight was loaded, 14:30 UTC, 44.1 gal on board burning 12.6 gph.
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
    const text = async (locator, expected) => {
      await page.waitForFunction(([s, i, e]) => document.querySelectorAll(s)[i]?.textContent === e, [locator.selector, locator.index ?? 0, expected], {timeout:5000})
        .catch(async () => assert.equal(await page.locator(locator.selector).nth(locator.index ?? 0).textContent(), expected, locator.selector));
    };
    await page.goto('http://localhost:8750/');
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await tap('Utilities');
    assert.deepEqual(await page.locator('.utilTiles button:not(.na)').allInnerTexts(), ['VCALC','Fuel Planning','DALT / TAS / Winds','Flight Timers']);

    // Flight Timers: the generic timer counts up, stops, and resets.
    await tap('Flight Timers');
    assert.equal(await page.locator('#title').innerText(), 'Utilities – Flight Timers');
    assert.equal(await key('Generic Timer').innerText(), '0:00:00');
    await tap('Start generic timer');
    await page.waitForTimeout(2300);
    await tap('Stop generic timer');
    assert.equal(await key('Generic Timer').innerText(), '0:00:02');
    await page.waitForTimeout(1200);
    assert.equal(await key('Generic Timer').innerText(), '0:00:02');
    await tap('Reset generic timer');
    assert.equal(await key('Generic Timer').innerText(), '0:00:00');
    // Counting down from a typed time; at zero it says so and counts up again.
    await tap('Generic Timer');
    await tap('2');
    await page.locator('#pageKey').tap();
    assert.equal(await page.locator('#title').innerText(), 'Utilities – Flight Timers');
    assert.equal(await key('Count direction').innerText(), 'Down');
    assert.equal(await key('Generic Timer').innerText(), '0:00:02');
    await tap('Start generic timer');
    await page.waitForFunction(() => document.getElementById('feedback').textContent === 'Timer expired.', null, {timeout:6000});
    assert.match(await key('Generic Timer').innerText(), /^0:00:0[01]$/);
    await tap('Stop generic timer');
    await tap('Reset generic timer');
    await tap('Count direction');
    assert.equal(await key('Count direction').innerText(), 'Up');

    // Flight timer and departure time: in the air since the panel first saw the aircraft, or since the flight was loaded.
    await text({selector:'output[aria-label="Flight timer"]'}, '0:00:00');
    assert.equal(await page.locator('output[aria-label="Departure time"]').innerText(), '14:30Z');
    await tap('Flight timer criteria');
    assert.equal(await key('Flight timer criteria').innerText(), 'Power On');
    await text({selector:'output[aria-label="Flight timer"]'}, '0:25:00');
    await tap('Departure time criteria');
    await text({selector:'output[aria-label="Departure time"]'}, '14:05Z');
    // The choices survive a reload.
    await page.reload();
    await tap('Utilities'); await tap('Flight Timers');
    assert.equal(await key('Flight timer criteria').innerText(), 'Power On');
    await text({selector:'output[aria-label="Flight timer"]'}, '0:25:00');
    await tap('Reset flight timer');
    await text({selector:'output[aria-label="Flight timer"]'}, '0:00:00');

    // Fuel Planning with X-Plane's fuel on board, fuel flow and ground speed.
    await page.locator('#back').tap();
    await tap('Fuel Planning');
    assert.equal(await page.locator('#title').innerText(), 'Utilities – Fuel Planning');
    await text({selector:'.fuelIn span'}, '44.1 GAL');
    assert.equal(await key('Fuel Flow').innerText(), '12.6 GPH');
    assert.equal(await key('Ground Speed').innerText(), '110 KT');
    const result = name => page.locator('.utilRes').filter({has:page.locator('small',{hasText:name})}).locator('b').innerText();
    assert.equal(await result('Range'), '386');
    assert.equal(await result('Efficiency'), '8.8');
    assert.equal(await result('Endurance'), '3:30');
    // No flight plan on the test server: the leg results stay blank.
    assert.equal(await key('Plan to').innerText(), 'DEST ____');
    assert.equal(await result('Fuel Required'), '___._');
    await tap('Plan to');
    assert.match(await key('Plan to').innerText(), /^ACTV /);
    // Typed values: Use Sensor Data off keeps the readings to edit.
    await tap('Use Sensor Data');
    assert.equal(await page.getByRole('button',{name:'Use Sensor Data'}).getAttribute('aria-pressed'), 'false');
    await tap('Ground Speed');
    for (const d of '100') await tap(d);
    await page.locator('#pageKey').tap();
    assert.equal(await key('Ground Speed').innerText(), '100 KT');
    assert.equal(await key('Est Fuel Remaining').innerText(), '44.1 GAL');
    assert.equal(await result('Range'), '350');
    // The planning arithmetic, with a leg: 100 NM at 100 kt burning 10 gph from 40 gal.
    assert.deepEqual(await page.evaluate(() => fuelResult({distance:100,fuel:40,flow:10,gs:100})),
      {endurance:4,range:400,efficiency:10,required:10,after:30,reserve:3});
    // Litres when the engine pages are set to litres.
    await page.evaluate(() => localStorage.setItem('panelFuelUnit','L'));
    await page.reload();
    await tap('Utilities'); await tap('Fuel Planning');
    await text({selector:'.fuelIn span'}, '166.9 L');
    assert.equal(await key('Fuel Flow').innerText(), '47.6 L/HR');
    assert.equal(await result('Efficiency'), '2.3');
    await page.evaluate(() => localStorage.clear());
    assert.deepEqual(errors, []);
    console.log('Utilities: Flight Timers and Fuel Planning work on the test server.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });
