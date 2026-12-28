// Radio stack page. It changes the radios it tests, so run it against the plugin's test server (stub X-Plane), not a real flight:
//   GTN_TEST_SERVER=1 node automation/test_avionics.cjs   (see plugin/README.md)
// GTN_AVIONICS_PORT=8751 runs it against the twin test server, whose ADF knob only follows X-Plane's ADF commands.
const assert = require('node:assert/strict');
const {chromium} = require('playwright-core');
const base = `http://localhost:${process.env.GTN_AVIONICS_PORT || 8750}`;
(async () => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? {executablePath:process.env.CHROME_PATH} : {channel:'chrome'});
  const state = async () => (await fetch(base+'/avionics-state')).json();
  const until = async (test, what) => {
    for (let i = 0; i < 40; i++) { if (test(await state())) return; await new Promise(r => setTimeout(r, 100)); }
    assert.fail('Aircraft did not show: '+what);
  };
  try {
    assert(process.env.GTN_TEST_SERVER, 'This test changes the radios: start the plugin test server and set GTN_TEST_SERVER=1.');
    const page = await browser.newPage({viewport:{width:800,height:1280},hasTouch:true});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(base+'/avionics');
    await page.waitForFunction(() => document.querySelector('output').hidden);
    assert.match(await page.locator('#connection').innerText(), /Controls enabled · X-Plane/);
    // Every radio fits a tablet in both orientations, with no scrolling.
    for (const size of [{width:800,height:1280},{width:1280,height:800},{width:412,height:915}]) {
      await page.setViewportSize(size);
      const fits = await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight && document.documentElement.scrollWidth <= innerWidth &&
        [...document.querySelectorAll('.unit')].every(u => { const r = u.getBoundingClientRect(); return r.bottom <= innerHeight && r.right <= innerWidth && u.scrollHeight <= u.clientHeight+1; }));
      assert(fits, 'Radio stack overflows at '+size.width+'x'+size.height);
      // DME above the transponder; every COM and NAV knob sits right of its swap key.
      const order = await page.evaluate(() => {
        const box = id => document.getElementById(id).getBoundingClientRect();
        const knobsRight = [...document.querySelectorAll('.comnav .controls')].every(c =>
          c.querySelector('.knob').getBoundingClientRect().left > c.querySelector('.flip').getBoundingClientRect().right);
        return {dmeFirst: box('dme').bottom <= box('xpdr').top, knobsRight};
      });
      assert.deepEqual(order, {dmeFirst:true, knobsRight:true}, 'Radio order at '+size.width+'x'+size.height);
    }
    await page.setViewportSize({width:800,height:1280});
    const s0 = await state();
    // Tapping a knob opens the keypad. COM 1: type 1 2 1 5 for 121.500 and set it as standby.
    const typeOn = async digits => { for (const d of digits) await page.locator('#padKeys button', {hasText:new RegExp('^'+d+'$')}).click(); };
    await page.getByRole('button', {name:'COM 1 frequency keypad'}).click();
    await page.locator('#pad[open]').waitFor();
    await typeOn('14');
    assert(await page.locator('#padSet').isDisabled(), 'COM 14x.xxx must be refused');
    assert.match(await page.locator('#padHint').innerText(), /Not a COM frequency/);
    await page.getByRole('button', {name:'Clear'}).click();
    await typeOn('1215');
    assert.equal(await page.locator('#padValue').innerText(), '121.5__ MHz');
    await page.getByRole('button', {name:'Set standby'}).click();
    await until(s => s.com1Standby === 121500, 'COM 1 standby 121.500');
    // "Set ACTIVE" tunes the active frequency; the old active moves to standby.
    await page.getByRole('button', {name:'COM 1 frequency keypad'}).click();
    await typeOn('123450');
    await page.getByRole('button', {name:'Set active'}).click();
    await until(s => s.com1Active === 123450 && s.com1Standby === s0.com1Active, 'COM 1 active 123.450');
    await page.getByRole('button', {name:'Swap COM 1 active and standby'}).click();
    await until(s => s.com1Active === s0.com1Active && s.com1Standby === 123450, 'COM 1 swap');
    // NAV 2 typed on the keypad from its standby window; a hardware keyboard works too.
    await page.locator('[data-k="nav2Standby"]').click();
    await page.keyboard.type('10850');
    await page.keyboard.press('Enter');
    await until(s => s.nav2Standby === 108500, 'NAV 2 standby 108.50');
    // The keypad fits a phone held sideways.
    await page.setViewportSize({width:915,height:412});
    await page.getByRole('button', {name:'NAV 1 frequency keypad'}).click();
    const padFits = await page.evaluate(() => { const r = document.querySelector('#pad').getBoundingClientRect(), d = document.querySelector('#pad');
      return r.top >= 0 && r.bottom <= innerHeight && d.scrollHeight <= d.clientHeight+1; });
    assert(padFits, 'Keypad overflows a landscape phone');
    await page.getByRole('button', {name:'Cancel'}).click();
    await page.setViewportSize({width:800,height:1280});
    // Audio panel.
    await page.getByRole('button', {name:'Transmit on COM 2'}).click();
    await until(s => s.mic === 7, 'COM 2 mic');
    await page.getByRole('button', {name:'Listen to NAV 1'}).click();
    await until(s => s.listen_nav1 === 1, 'NAV 1 audio');
    await page.getByRole('button', {name:'Transmit on COM 1'}).click();
    await page.getByRole('button', {name:'Listen to NAV 1'}).click();
    // Transponder code, mode and ident.
    for (const d of '4521') await page.getByRole('button', {name:'Digit '+d}).click();
    await until(s => s.xpdrCode === 4521, 'squawk 4521');
    await page.getByRole('button', {name:'Transponder SBY'}).click();
    await until(s => s.xpdrMode === 1, 'transponder standby');
    // The active mode key lights its green lamp; the others stay dark.
    await page.waitForFunction(() => document.querySelector('[aria-label="Transponder SBY"] .led') &&
      getComputedStyle(document.querySelector('[aria-label="Transponder SBY"] .led')).backgroundColor === 'rgb(109, 255, 138)' &&
      getComputedStyle(document.querySelector('[aria-label="Transponder ALT"] .led')).backgroundColor !== 'rgb(109, 255, 138)');
    await page.getByRole('button', {name:'Set VFR code 1200'}).click();
    await page.getByRole('button', {name:'Transponder ALT'}).click();
    await page.getByRole('button', {name:'Ident'}).click();
    await until(s => s.xpdrIdent === 1 && s.xpdrMode === 3 && s.xpdrCode === 1200, 'ident in ALT on 1200');
    // ADF: tune the standby, swap, BFO.
    const a0 = await state();
    await page.getByRole('button', {name:'ADF frequency keypad'}).click();
    await page.locator('#padKeys button', {hasText:/^3$/}).click();
    await page.locator('#padKeys button', {hasText:/^5$/}).click();
    await page.locator('#padKeys button', {hasText:/^0$/}).click();
    await page.getByRole('button', {name:'Set standby'}).click();
    await until(s => s.adfStandby === 350, 'ADF standby 350');
    await page.getByRole('button', {name:'Swap ADF active and standby'}).click();
    await until(s => s.adfActive === 350 && s.adfStandby === a0.adfActive, 'ADF swap');
    await page.getByRole('button', {name:'Beat frequency oscillator'}).click();
    await until(s => s.adfMode === 3, 'ADF BFO');
    await page.getByRole('button', {name:'Beat frequency oscillator'}).click();
    await until(s => s.adfMode === 2, 'ADF BFO off');
    await page.waitForFunction(() => document.querySelector('[aria-label="Beat frequency oscillator"]').getAttribute('aria-pressed') === 'false');
    // SET/RST restarts X-Plane's timer, and the ADF shows it as ET; FLT/ET shows X-Plane's flight time.
    await page.getByRole('button', {name:'Restart elapsed timer'}).click();
    await until(s => s.etSec > 0 && s.etSec < 5, 'ET restarted and running');
    await page.waitForFunction(() => /^0:0\d$/.test(document.querySelector('#adf [data-a="right"]').textContent));
    await page.getByRole('button', {name:'Show flight or elapsed time'}).click();
    const flt = Math.floor((await state()).fltSec/60)%100+':';
    await page.waitForFunction(prefix => document.querySelector('#adf [data-a="label"]').textContent === 'FLT' &&
      document.querySelector('#adf [data-a="right"]').textContent.startsWith(prefix), flt);
    // ADF power off and back on, and ANT. On the twin server this goes through the Chieftain-style ADF panel.
    // Each key toggles from what the page shows, so wait for the page to show the last change before the next press.
    const adfShows = mode => page.waitForFunction(m => document.querySelector('#adf [data-a="mode"]').textContent === m, mode);
    await page.getByRole('button', {name:'ADF power'}).click();
    await until(s => s.adfMode === 0, 'ADF off');
    await adfShows('');
    await page.getByRole('button', {name:'ADF power'}).click();
    await until(s => s.adfMode === 2, 'ADF on');
    await adfShows('ADF');
    await page.getByRole('button', {name:'ADF or antenna mode'}).click();
    await until(s => s.adfMode === 1, 'ADF antenna');
    await adfShows('ANT');
    await page.getByRole('button', {name:'ADF or antenna mode'}).click();
    await until(s => s.adfMode === 2, 'ADF mode');
    // DME shows the selected NAV receiver.
    await page.getByRole('button', {name:'DME from NAV 1'}).click();
    await page.getByRole('button', {name:'Show distance, ground speed and time'}).click();
    assert.match(await page.locator('[data-d="nm"]').innerText(), /^\d+\.\d$/);
    // DME and ADF selector keys light their green lamp only for the active choice.
    const lit = await page.evaluate(() => Object.fromEntries(['DME from NAV 1','DME from NAV 2','Show distance and frequency',
      'Show distance, ground speed and time','ADF power','Beat frequency oscillator'].map(name =>
      [name, getComputedStyle(document.querySelector(`[aria-label="${name}"] .led`)).backgroundColor === 'rgb(109, 255, 138)'])));
    assert.deepEqual(lit, {'DME from NAV 1':true,'DME from NAV 2':false,'Show distance and frequency':false,
      'Show distance, ground speed and time':true,'ADF power':true,'Beat frequency oscillator':false});
    // Transponder modes past ALT, and a pressure altitude below 0 ft.
    const transponder = (xpdrMode, pressureAlt) => page.evaluate(([mode, alt]) => {
      const keep = state; delete pend.xpdrMode;
      state = {...state, xpdrIdent:0, xpdrMode:mode, pressureAlt:alt}; render();
      const shown = [modeKeys.map(b => b.getAttribute('aria-pressed') === 'true' ? '1' : '0').join(''), $('[data-x="mode"]', xpdr).textContent, $('[data-x="alt"]', xpdr).textContent];
      state = keep; render(); return shown;
    }, [xpdrMode, pressureAlt]);
    assert.deepEqual(await transponder(3, -60), ['0001', 'ALT', 'PRESS ALTFL -001']);
    assert.deepEqual(await transponder(7, 35000), ['0001', 'TA/RA', 'PRESS ALTFL 350']);
    assert.deepEqual(await transponder(3, -20), ['0001', 'ALT', 'PRESS ALTFL 000']);
    assert.deepEqual(await transponder(5, 100), ['0000', 'GND', '']);
    assert.deepEqual(errors, []);
    console.log('avionics: ok');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exit(1); });
