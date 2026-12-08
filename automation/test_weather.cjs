// Weather page, METAR list and report, and the map's precipitation overlay, on the plugin's test server (a C172
// near David, Panama, on port 8750). The test server invents the weather (plugin/tests/xplm_stub.cpp): a squall
// line 30-40 NM north-northeast with thunderstorm cores, a thunderstorm over Golfito (MRGF) and light rain at
// David (MPDA), whose METAR is the only "downloaded" one. Read only.
const assert = require('node:assert/strict');
const {chromium} = require('playwright-core');
const base = 'http://localhost:8750';
(async () => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? {executablePath:process.env.CHROME_PATH} : {channel:'chrome'});
  try {
    const page = await browser.newPage({viewport:{width:1280,height:800},hasTouch:true});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const tap = name => page.getByRole('button',{name,exact:true}).tap();
    // Pixels of a color on the map canvas.
    const count = (r, g, b) => page.locator('#movingMap').evaluate((c, [r, g, b]) => {
      const {data} = c.getContext('2d').getImageData(0, 0, c.width, c.height);
      let n = 0;
      for (let i = 0; i < data.length; i += 4) if (Math.abs(data[i]-r) < 30 && Math.abs(data[i+1]-g) < 30 && Math.abs(data[i+2]-b) < 30) n++;
      return n;
    }, [r, g, b]);
    const red = () => count(230, 0, 0), magenta = () => count(212, 0, 212);

    await page.goto(base + '/');
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.locator('.homeTiles button').first().waitFor();
    assert.equal(await page.locator('.homeTiles button[data-na="Weather"]').count(), 0, 'Weather is no longer grayed out');

    // Home > Weather: the precipitation map, METAR flags, and the status over it.
    await page.locator('.homeTiles button', {hasText: 'Weather'}).tap();
    assert.equal(await page.locator('#title').innerText(), 'Weather');
    await page.waitForFunction(() => /X-Plane/.test(document.getElementById('wxStatus')?.textContent));
    assert.match(await page.locator('#wxStatus').innerText(), /^Precipitation · X-Plane · /);
    await page.waitForTimeout(300);
    assert(await red() > 200, 'heavy rain cores drawn');
    assert(await magenta() > 20, 'extreme cores drawn');
    assert(await count(47, 139, 255) > 30, 'MVFR flags (David, Golfito)');
    // Range: In and Out step through 5-100 NM, starting at 50.
    await page.locator('#rangeOut').tap(); await page.locator('#rangeOut').tap(); await page.locator('#rangeOut').tap();
    assert.equal(await page.evaluate(() => localStorage.getItem('gtnWeatherRange')), '7');
    await page.locator('#rangeIn').tap(); await page.locator('#rangeIn').tap();
    assert.equal(await page.evaluate(() => localStorage.getItem('gtnWeatherRange')), '5');

    // The legend opens over the map and follows the product.
    assert.equal(await page.locator('#wxLegend').isHidden(), true);
    await tap('Legend');
    assert.deepEqual(await page.locator('#wxLegend h3').allInnerTexts(), ['Rain', 'METAR']);
    await tap('Legend');
    assert.equal(await page.locator('#wxLegend').isHidden(), true);

    // Menu: cloud tops replace precipitation; METAR flags can go.
    await tap('Menu');
    assert.equal(await page.locator('#title').innerText(), 'Weather Menu');
    await tap('Cloud Tops · Off');
    assert.deepEqual(await page.locator('#screen .grid button').allInnerTexts(),
      ['Precipitation · Off', 'Cloud Tops · On', 'METAR Flags · On', 'Orientation · Track Up']);
    await tap('METAR Flags · On');
    await tap('Back');
    assert.match(await page.locator('#wxStatus').innerText(), /^Cloud Tops/);
    await page.waitForTimeout(200);
    assert.equal(await red(), 0, 'no precipitation with cloud tops');
    assert(await count(242, 245, 248) > 100, 'highest cloud tops drawn');
    assert.equal(await count(47, 139, 255), 0, 'no METAR flags');
    await tap('Menu'); await tap('Precipitation · Off'); await tap('METAR Flags · Off'); await tap('Back');

    // METARs: nearest first, flight category, raw text; a row opens the decoded report.
    await tap('METARs');
    assert.equal(await page.locator('#title').innerText(), 'METAR List');
    await page.locator('.wxRow').first().waitFor();
    assert.deepEqual(await page.locator('.wxRow strong').allInnerTexts(), ['MPDA', 'MRGF', 'MPBO', 'MRPM', 'MPCH']);
    assert.deepEqual(await page.locator('.wxRow span:first-of-type').allInnerTexts(), ['MVFR', 'MVFR', 'VFR', 'VFR', 'VFR']);
    await page.locator('.wxRow').nth(1).tap();
    assert.equal(await page.locator('#title').innerText(), 'MRGF METAR');
    assert.equal(await page.locator('.wxReport pre').innerText(), 'MRGF 081430Z 24014G22KT 5000 TSRA SCT019 BKN022CB FEW310 26/24 Q1010');
    const decoded = Object.fromEntries((await page.locator('.wxReport dl').evaluate(dl =>
      [...dl.querySelectorAll('dt')].map(dt => [dt.textContent, dt.nextElementSibling.textContent]))));
    assert.deepEqual(decoded, {
      'Observed': 'Day 08, 14:30 UTC', 'Wind': '240° at 14 kt, gusts 22 kt', 'Visibility': '5 km', 'Weather': 'Thunderstorm with rain',
      'Clouds': 'Scattered 1,900 ft\nBroken 2,200 ft cumulonimbus\nFew 31,000 ft', 'Temperature': '26°C', 'Dew point': '24°C',
      'Altimeter': '1010 hPa (29.83 inHg)'});
    assert.match(await page.locator('.wxReport small').innerText(), /no downloaded report/);
    await tap('Back'); await page.locator('.wxRow').first().tap();
    assert.match(await page.locator('.wxReport small').innerText(), /last downloaded/);
    assert.equal(await page.locator('.wxReport header b').innerText(), 'MVFR');

    // A METAR flag on the weather map opens its report too: David's, next to the aircraft.
    await page.locator('#home').tap(); await page.locator('.homeTiles button', {hasText: 'Weather'}).tap();
    await page.waitForFunction(() => wxFlags.length > 0);
    const flag = await page.evaluate(() => { const f = wxFlags.find(f => f.a.id === 'MPDA'); const b = document.getElementById('movingMap').getBoundingClientRect(); return [b.left + f.x, b.top + f.y]; });
    await page.mouse.click(...flag);
    assert.equal(await page.locator('#title').innerText(), 'MPDA METAR');

    // Map Menu: precipitation on the moving map, off by default.
    await page.locator('#home').tap(); await page.locator('.homeTiles button', {hasText: 'Map'}).first().tap();
    await page.waitForTimeout(300);
    assert.equal(await red(), 0, 'no precipitation on the map by default');
    await page.locator('#mapMenuKey').tap();
    await tap('Precipitation · Off');
    assert.equal(await page.evaluate(() => localStorage.getItem('gtnMapNexrad')), 'on');
    await tap('Back');
    for (let i = 0; i < 5; i++) await page.locator('#rangeOut').tap();  // 7.5 to 50 NM, to see the squall line
    await page.waitForTimeout(300);
    assert(await count(200, 28, 15) > 50, 'precipitation drawn on the map');

    assert.deepEqual(errors, []);
    console.log('weather page checks passed');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
