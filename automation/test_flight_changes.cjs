// The GTN page while things change or go wrong in flight, on the plugin's test server (port 8750) with samples handed to
// the browser: an approach missing from the navigation data, no waypoint nearby, VCALC's target and messages, flight
// timers with the page closed, Direct-To with a course, and the G5 altitude below sea level.
const assert = require('node:assert/strict');
const {chromium} = require('playwright-core');
(async () => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? {executablePath:process.env.CHROME_PATH} : {channel:'chrome'});
  // A page of its own: `plane` overrides the aircraft readings, `plan` the flight plan, `posts` collects control requests.
  async function open(plane = {}, plan, setUp) {
    const context = await browser.newContext({viewport:{width:1280,height:800},hasTouch:true}), page = await context.newPage();
    Object.assign(page, {plane, posts:[], errors:[]});
    page.on('pageerror', error => page.errors.push(error.message));
    await page.route('**/cockpit', async route => {
      try { const response = await route.fetch(); await route.fulfill({response, json:{...await response.json(), ...page.plane}}); } catch {}
    });
    await page.route('**/control', route => { page.posts.push(route.request().postDataJSON()); return route.fulfill({status:204}); });
    if (plan) await page.route(/\/route(\?.*)?$/, route => route.fulfill({json:plan}));
    await setUp?.(page);
    await page.goto('http://localhost:8750/');
    await page.waitForFunction(() => aircraft && flightRoute);
    return page;
  }
  const done = async page => { assert.deepEqual(page.errors, []); await page.context().close(); };
  const feedback = (page, text) => page.waitForFunction(t => document.getElementById('feedback').textContent === t, text, {timeout:5000});
  const rows = [{segment:0,index:0,id:'BOXER',kind:11,alt:0,lat:8.141,lon:-82.435}, {segment:0,index:1,id:'MPDA',kind:1,alt:0,lat:8.391,lon:-82.435}];
  const plan = {revision:'test', fields:{ADES:'MPDA',CYCLE:'2406'}, enroute:[], legs:rows, elevations:{MPDA:89}};
  const flying = {gpsFix:'BOXER', distance:10, senseGs:120/1.94384449, procedure:''};
  try {
    // An approach the navigation data does not have: a message, and the panel stays alive.
    {
      const page = await open({airport:'MPDA', procedure:'R99', transition:'', gpsFix:'BOXER'},
        {...plan, fields:{...plan.fields, APP:'R99'}});
      await feedback(page, 'No details for approach MPDA RNAV 99 in the navigation data.');
      await page.waitForTimeout(1500);
      assert.equal(await page.locator('#coupling').innerText(), '');
      assert.equal(await page.locator('[data-mode="VS"]').isDisabled(), false);
      for (const name of ['Map', 'Flight Plan', 'PROC']) {
        await page.evaluate(() => { historyStack = []; page = 'Home'; render(); });
        await page.getByRole('button',{name,exact:true}).tap();
        await page.waitForTimeout(300);
        assert.equal(await page.locator('#coupling').innerText(), '', name);
      }
      await done(page);
    }
    // No NDB nearby: one request, not a stream of them.
    {
      let requests = 0;
      // Only the NDB requests: the page's own lookups for the radio strip can still arrive after it has opened.
      const page = await open({}, null, page => page.route('**/points?*', route => {
        if (new URL(route.request().url()).searchParams.get('kind') === '2') requests++;
        return route.fulfill({json:[]});
      }));
      await page.evaluate(() => openWptInfo(2));
      await page.waitForTimeout(2000);
      assert.equal(requests, 1);
      await done(page);
    }
    // VCALC: "Approaching target altitude" on the way down, not in level flight or climbing through the same altitudes.
    {
      const page = await open({...flying, senseAlt:1300}, plan);
      await page.evaluate(() => {
        window.said = []; const toast = utilityToast;
        utilityToast = text => { said.push(text); toast(text); };
      });
      const said = async altitude => {
        page.plane.senseAlt = altitude;
        await page.waitForFunction(a => aircraft?.senseAlt === a, altitude); await page.waitForTimeout(200);
        return (await page.evaluate(() => said.splice(0))).filter(t => t.includes('target altitude'));
      };
      for (const altitude of [1300, 900, 1200, 1400, 3000]) assert.deepEqual(await said(altitude), [], altitude + ' ft');
      assert.deepEqual(await said(1400), ['VCALC: Approaching target altitude.']);
      // Its target, until one is chosen, is the runway of the loaded approach and not the end of the missed approach.
      assert.equal(await page.evaluate(async () => {
        const nav = await getProcedure('MPDA', 'R04');
        gpsPlan = {nav, transition:'ENLIX'};
        const approach = legs('ENLIX', nav).map((l, index) => ({segment:2, index, id:l.fix, lat:nav.coords[l.fix][0], lon:nav.coords[l.fix][1]}));
        return vcalcResult({...VCALC_DEFAULTS, target:null}, {...aircraft, gpsFix:'ENLIX', procedure:'R04', senseAlt:5000}, {legs:approach}).target;
      }), 'RW04');
      await done(page);
    }
    // Flight timers: the plugin followed the flight while no page was open; a reset counts from there; a new flight starts afresh.
    {
      const page = await open({flightId:1, flightTime:100, airSec:0, departUtc:null, liftoffs:0, flying:false, onGround:1});
      const read = () => page.evaluate(() => [flightTimerSeconds(aircraft), utcClock(departureUtc(aircraft))]);
      const reopen = async plane => {
        await page.goto('about:blank'); Object.assign(page.plane, plane);
        await page.goto('http://localhost:8750/'); await page.waitForFunction(() => aircraft);
      };
      assert.deepEqual(await read(), [0, '__:__']);
      await reopen({flightTime:1300, airSec:1100, departUtc:50400, liftUtc:50400, liftoffs:1, flying:true, onGround:0});
      assert.deepEqual(await read(), [1100, '14:00Z']);
      await page.evaluate(() => { page = 'Flight Timers'; render(); });
      await page.getByRole('button',{name:'Reset flight timer'}).tap();
      await reopen({flightTime:1360, airSec:1160});
      assert.deepEqual(await read(), [60, '14:00Z']);
      await reopen({flightId:2, flightTime:1500, airSec:20, departUtc:54000, liftUtc:54000});
      assert.deepEqual(await read(), [20, '15:00Z']);
      // Departure time reset on the ground: blank until the next lift-off.
      await reopen({flying:false, onGround:1});
      await page.evaluate(() => { page = 'Flight Timers'; render(); });
      await page.getByRole('button',{name:'Reset departure time'}).tap();
      assert.equal((await read())[1], '__:__');
      await reopen({liftoffs:2, liftUtc:57600, flying:true, onGround:0});
      assert.equal((await read())[1], '16:00Z');
      await done(page);
    }
    // Direct-To with a course: OBS is switched on only if it is off.
    for (const [seq, expected] of [[1, ['route','gps_obs']], [0, ['route','gps-obs','gps_obs']]]) {
      const page = await open({...flying, seq}, plan);
      await page.evaluate(() => {
        directTo = {tab:'Waypoint', point:flightRoute.legs[0], leg:flightRoute.legs[0], revision:flightRoute.revision, course:90};
        page = 'Direct-To'; render();
      });
      await page.locator('#pageKey').tap();
      await page.waitForFunction(() => page === 'Map' && !sending);
      assert.deepEqual(page.posts.map(p => p.action), expected);
      await done(page);
    }
    // The G5's altitude readout above and below sea level: hundreds, then the rolling last two digits.
    {
      const page = await browser.newPage();
      await page.goto('http://localhost:8750/g5');
      const readout = value => page.evaluate(v => {
        const drawn = [], context = document.createElement('canvas').getContext('2d'), paint = CanvasRenderingContext2D.prototype.fillText;
        CanvasRenderingContext2D.prototype.fillText = function(text, x, y) { drawn.push([String(text), y]); };
        try { tape(context, 300, v, 100, .5); } finally { CanvasRenderingContext2D.prototype.fillText = paint; }
        const hundreds = drawn.findIndex(([, y]) => y === 133);
        return drawn[hundreds][0] + ' ' + drawn.slice(hundreds + 1).sort((a, b) => Math.abs(a[1] - 133) - Math.abs(b[1] - 133))[0][0];
      }, value);
      assert.deepEqual([await readout(1240), await readout(40), await readout(-40), await readout(-140)], ['12 40', '0 40', '- 40', '-1 40']);
      await page.close();
    }
    // A METAR's own forecast is not the weather now.
    {
      const page = await open();
      const visibility = metar => page.evaluate(m => Object.fromEntries(decodeMetar(m)).Visibility, metar);
      assert.equal(await visibility('EGLL 281150Z 24010KT 6000 -RA BKN012 08/03 Q1018 BECMG 9999 NSW'), '6 km');
      assert.equal(await visibility('EGLL 281150Z 24010KT 9999 FEW030 08/03 Q1018 TEMPO 2000 BKN006'), '10 km or more');
      await done(page);
    }
    // An airport whose data failed to load is tried again by itself.
    {
      let failing = true;
      const page = await open({}, null, page => page.route('**/procedure?*', route => failing ? route.abort() : route.continue()));
      await page.evaluate(async () => openWptInfo(1, (await navGet('/points', {q:'MPDA', kind:1, lat:8.3, lon:-82.5}))[0]));
      await page.getByText('Airport data unavailable').waitFor();
      failing = false;
      await page.locator('.wpPanel .elev').waitFor({timeout:15000});
      await done(page);
    }
    // A browser that blocks site storage: the panel works, and keeps its settings until it closes.
    {
      const page = await open({}, null, page => page.addInitScript(() =>
        Object.defineProperty(window, 'localStorage', {configurable:true, get() { throw new DOMException('denied', 'SecurityError'); }})));
      await page.getByRole('button',{name:'Map',exact:true}).tap();
      await page.locator('#orientation').tap();
      assert.equal(await page.evaluate(() => localStorage.getItem('gtnMapOrientation')), 'north');
      await done(page);
    }
    // The G5 without one value, and without one it cannot do without.
    for (const [key, blank] of [['oat', false], ['glide', false], ['pitch', true]]) {
      const page = await browser.newPage(), errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.route('**/g5-state', async route => {
        try { const response = await route.fetch(); await route.fulfill({response, json:{...await response.json(), hasGlide:1, [key]:null}}); } catch {}
      });
      await page.goto('http://localhost:8750/g5');
      await page.waitForTimeout(1500);
      assert.equal(await page.locator('output').isVisible(), blank, key);
      if (key === 'glide') assert.equal(await page.evaluate(() => last.hasGlide), 0);
      assert.deepEqual(errors, []);
      await page.close();
    }
    console.log('Changes in flight: the GTN and G5 keep up on the test server.');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exit(1); });
