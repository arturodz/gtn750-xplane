// Engine panel (/engines). Read only; runs against the plugin in X-Plane or its test server.
// On the test server it checks the single-engine C172 on port 8750 and, when GTN_TWIN_PORT is set, the
// turbocharged twin the test server plays with GTN_STUB_AIRCRAFT=twin (see plugin/README.md).
const assert = require('node:assert/strict');
const {chromium} = require('playwright-core');
const sizes = [{width:800,height:1280},{width:1280,height:800},{width:412,height:915},{width:915,height:412}];

async function check(browser, port, expect) {
  const base = 'http://localhost:'+port;
  const state = await (await fetch(base+'/engines-state')).json();
  const page = await browser.newPage({viewport:sizes[0],hasTouch:true});
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(base+'/engines');
  await page.waitForFunction(() => document.getElementById('status').hidden);
  // One bar per engine on every gauge, labelled L/R on a twin.
  const gauges = await page.locator('.gauge').evaluateAll(cards => cards.map(c => ({
    name:c.dataset.g, engines:[...c.querySelectorAll('.eng')].map(e => e.textContent.trim()),
    values:[...c.querySelectorAll('.val')].map(v => v.textContent)})));
  if (process.env.GTN_TEST_SERVER) assert.deepEqual(gauges.map(g => g.name), expect.gauges);
  for (const g of gauges) assert.deepEqual(g.engines, expect.labels, 'engine labels on '+g.name);
  // Values shown are the ones the plugin reports.
  const rpm = gauges.find(g => g.name === 'rpm');
  assert.deepEqual(rpm.values, state.engines.map(e => Number.isFinite(e.rpm) ? String(Math.round(e.rpm/10)*10) : '--'));
  const cht = gauges.find(g => g.name === 'cht');
  assert.deepEqual(cht.values, state.engines.map(e => Number.isFinite(e.cht) ? String(Math.round(e.cht)) : '--'));
  // Cylinders: one card per engine with one column per cylinder.
  const cylinders = await page.locator('.cylcard').evaluateAll(cards => cards.map(c => c.querySelectorAll('.cy').length));
  assert.deepEqual(cylinders, state.cylinders ? state.engines.map(() => state.cylinders) : []);
  // Fuel tanks as the plugin names them.
  const tanks = await page.locator('.tank b').allInnerTexts();
  assert.deepEqual(tanks, state.fuel.tanks.map(t => t.name));
  if (process.env.GTN_TEST_SERVER) {
    assert.deepEqual(tanks, expect.tanks);
    for (const [selector, level] of expect.levels)
      assert.match(await page.locator(selector).getAttribute('class'), new RegExp('\\b'+level+'\\b'), selector+' should be '+level);
    if (expect.peak) assert.equal(await page.locator(expect.peak).getAttribute('class'), 'cy caution peak');
  }
  // Limits: yellow above the green range, red at a red line, low limits ignored on a stopped engine.
  const judged = await page.evaluate(() => {
    const band = {redLow:25, yellowLow:60, yellowHigh:200, redHigh:240};
    return [judge(100, band, true), judge(210, band, true), judge(240, band, true), judge(40, band, true), judge(20, band, true), judge(0, band, false), judge(5, undefined, true)];
  });
  assert.deepEqual(judged, ['', 'caution', 'warning', 'caution', 'warning', '', '']);
  // RPM and MAP at the red line itself are takeoff power, not an alert.
  assert.deepEqual(await page.evaluate(() => [2700, 2705, 2720].map(v => judge(v, {yellowHigh:2700, redHigh:2700}, true, 10))), ['', 'caution', 'warning']);
  // Everything fits a phone and a tablet in both orientations, with no scrolling.
  for (const size of sizes) {
    await page.setViewportSize(size);
    await page.waitForTimeout(100);
    const overflow = await page.evaluate(() => {
      const bad = [];
      if (document.documentElement.scrollHeight > innerHeight || document.documentElement.scrollWidth > innerWidth) bad.push('page');
      for (const el of document.querySelectorAll('.card,.val,.cy output,.tank output,.stat output')) {
        const r = el.getBoundingClientRect(), card = el.closest('.card').getBoundingClientRect();
        if (r.bottom > innerHeight || r.right > innerWidth || r.bottom > card.bottom+1 || r.right > card.right+1 || r.left < card.left-1) bad.push(el.className || el.tagName);
        if (el.classList.contains('card') && (el.scrollHeight > el.clientHeight+1 || el.scrollWidth > el.clientWidth+1)) bad.push(el.getAttribute('aria-label'));
      }
      return bad;
    });
    assert.deepEqual(overflow, [], 'Engine panel overflows at '+size.width+'x'+size.height);
  }
  // The status line opens the help.
  await page.locator('#connection').click();
  assert.match(await page.locator('#helpStatus').innerText(), expect.summary);
  await page.locator('#help').getByRole('button', {name:'Close'}).click();
  // Units key: °C and litres, saved on the device; bars keep their positions.
  assert.equal(await page.locator('#unitsKey').innerText(), '°F · GAL');
  const fill = () => page.locator('[data-g="cht"] .fill').first().evaluate(f => f.style.height);
  const before = await fill();
  await page.locator('#unitsKey').click();
  await page.getByRole('button', {name:'°C', exact:true}).click();
  await page.getByRole('button', {name:'Litres', exact:true}).click();
  await page.locator('#unitsDialog').getByRole('button', {name:'Done'}).click();
  assert.equal(await page.locator('#unitsKey').innerText(), '°C · L');
  assert.equal(await page.locator('[data-g="cht"] h3 small').innerText(), '°C');
  assert.equal(await page.locator('[data-g="flow"] h3 small').innerText(), 'L/H');
  const now = await (await fetch(base+'/engines-state')).json();
  if (Number.isFinite(now.engines[0].cht)) assert(Math.abs(Number(await page.locator('[data-g="cht"] .val').first().innerText()) - (now.engines[0].cht-32)/1.8) <= 2);
  assert.equal(await fill(), before);
  assert.equal(await page.locator('#fuelUnit').innerText(), 'litres');
  await page.reload();
  await page.waitForFunction(() => document.getElementById('status').hidden);
  assert.equal(await page.locator('[data-g="oilT"] h3 small').innerText(), '°C');
  assert.deepEqual(errors, []);
  await page.close();
}

(async () => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? {executablePath:process.env.CHROME_PATH} : {channel:'chrome'});
  try {
    await check(browser, 8750, {gauges:['map','rpm','flow','oilP','oilT','cht','egt'], labels:[''], tanks:['L','R'],
      levels:[['[data-g="cht"] .bar', 'bar'], ['[data-g="oilP"] .bar', 'bar']], summary:/Single engine/});
    if (process.env.GTN_TWIN_PORT) {
      await check(browser, Number(process.env.GTN_TWIN_PORT), {gauges:['map','rpm','flow','fuelP','oilP','oilT','cht','egt','tit'], labels:['L','R'],
        tanks:['L OUT','L IN','R IN','R OUT'], levels:[['[data-g="cht"] [data-e="1"]', 'caution'], ['[data-g="cht"] [data-e="0"]', 'bar']],
        peak:'.cylcard[data-e="1"] [data-c="2"]', summary:/2 engines, 6 cylinders each, turbocharged/});
    } else console.log('engines: GTN_TWIN_PORT not set, twin not checked');
    console.log('engines: ok');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exit(1); });
