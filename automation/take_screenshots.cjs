// Takes the README screenshots (docs/screenshots) from the plugin's test server, as PNG files.
// Needs the C172 test server on port 8750 and the twin on GTN_TWIN_PORT (8751); see the Screenshots workflow.
//   node automation/take_screenshots.cjs <output folder>
// It changes the transponder to ALT on the test server, so do not run it against X-Plane.
const path = require('node:path');
const fs = require('node:fs');
const {chromium} = require('playwright-core');
const out = process.argv[2] || 'screenshots';
const base = 'http://localhost:8750';
const twin = 'http://localhost:' + (process.env.GTN_TWIN_PORT || 8751);
const landscape = {width:1280, height:800}, portrait = {width:800, height:1280}, phone = {width:412, height:915};
// The test server does not fly the autopilot: give the GFC 500 a sample state so its lamps show.
const gfcSample = {AP:1, FD:1, HDG:2, VS:2, ALT:1, bug:270, vs:500, altitude:5000};
// It has no flight plan either: for VCALC, a sample plan (BOXER, then MPDA 15 NM on) and an aircraft 10 NM from BOXER
// at 6,500 ft and 120 kt, as in automation/test_vcalc.cjs.
const vcalcPlane = {gpsFix:'BOXER', distance:10, senseAlt:6500, senseGs:120/1.94384449, procedure:''};
const vcalcPlan = {revision:'screenshot', fields:{ADES:'MPDA', CYCLE:'2406'},
  enroute:[{id:'BOXER',kind:11,via:'DRCT',lat:8.141,lon:-82.435},{id:'MPDA',kind:1,via:'ADES',lat:8.391,lon:-82.435}],
  legs:[{segment:0,index:0,id:'BOXER',alt:0,lat:8.141,lon:-82.435},{segment:0,index:1,id:'MPDA',alt:0,lat:8.391,lon:-82.435}],
  elevations:{MPDA:89}};

(async () => {
  fs.mkdirSync(out, {recursive:true});
  const browser = await chromium.launch(process.env.CHROME_PATH ? {executablePath:process.env.CHROME_PATH} : {channel:'chrome'});
  const shoot = async (name, viewport, url, prepare = async () => {}, clip) => {
    const context = await browser.newContext({viewport, deviceScaleFactor:1.5, hasTouch:true});
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await prepare(page, 'before');
    await page.goto(url);
    await page.waitForTimeout(1500);  // The pages poll the plugin, so the network never goes idle.
    await prepare(page, 'after');
    await page.waitForTimeout(2500);
    // A clip function picks one element, such as the GTN unit without the GFC 500 beside it.
    const area = clip ? await clip(page) : undefined;
    await page.screenshot({path:path.join(out, name + '.png'), ...(area && {clip:area})});
    await page.unrouteAll({behavior:'ignoreErrors'});
    await context.close();
    if (errors.length) throw Error(name + ': ' + errors.join('; '));
    console.log('Saved', name);
  };
  const gtnMap = async (page, step) => {
    if (step === 'before') {
      await page.route('**/cockpit', async route => {
        try {
          const response = await route.fetch();
          await route.fulfill({response, json:{...await response.json(), ...gfcSample}});
        } catch {}  // The page closed while a poll was in flight.
      });
      return;
    }
    await page.getByRole('button', {name:'Map', exact:true}).click();
    await page.waitForFunction(() => page === 'Map');
    await page.waitForTimeout(3000);
  };
  // GTN pages: open them from Home with a tap per key, then show only the GTN unit (bezel included).
  const gtnUnit = async page => {
    const box = await page.locator('nav.bezel').locator('xpath=..').boundingBox();
    return {x:Math.max(0, box.x - 4), y:Math.max(0, box.y - 4), width:box.width + 8, height:box.height + 8};
  };
  const gtnPage = (...keys) => async (page, step) => {
    if (step === 'before') return;
    await page.locator('.homeTiles button').first().waitFor();
    for (const key of keys) {
      await page.getByRole('button', {name:key, exact:true}).tap();
      await page.waitForTimeout(500);
    }
  };
  const gtnVcalc = async (page, step) => {
    if (step === 'before') {
      await page.route('**/cockpit', async route => {
        try {
          const response = await route.fetch();
          await route.fulfill({response, json:{...await response.json(), ...vcalcPlane}});
        } catch {}
      });
      await page.route(/\/route(\?.*)?$/, route => route.fulfill({json:vcalcPlan}));
      return;
    }
    await gtnPage('Utilities', 'VCALC')(page, step);
    await page.locator('.vcalcStatus b', {hasText:'Time to TOD'}).waitFor();
  };
  try {
    await shoot('gtn-tablet-landscape', landscape, base + '/', gtnMap);
    await shoot('gtn-tablet-portrait', portrait, base + '/', gtnMap);
    await shoot('g5-phone', phone, base + '/g5');
    await shoot('radios-tablet-portrait', portrait, base + '/avionics', async (page, step) => {
      if (step === 'after') await page.getByRole('button', {name:'Transponder ALT'}).click();
    });
    await shoot('single-engine-tablet-landscape', landscape, base + '/single-engine');
    await shoot('engines-tablet-landscape', landscape, twin + '/engines');
    await shoot('gtn-engine-tablet-landscape', landscape, base + '/gtn-engine', gtnMap);
    await shoot('panel-switcher', landscape, base + '/single-engine', async (page, step) => {
      if (step === 'after') await page.getByRole('button', {name:'Switch panel'}).click();
    });
    await shoot('gtn-home', landscape, base + '/', gtnPage(), gtnUnit);
    await shoot('gtn-traffic', landscape, base + '/', gtnPage('Traffic'), gtnUnit);
    await shoot('gtn-weather', landscape, base + '/', gtnPage('Weather'), gtnUnit);
    await shoot('gtn-metars', landscape, base + '/', gtnPage('Weather', 'METARs'), gtnUnit);
    await shoot('gtn-airspace', landscape, base + '/', gtnPage('Nearest', 'Airspace'), gtnUnit);
    await shoot('gtn-vcalc', landscape, base + '/', gtnVcalc, gtnUnit);
    await shoot('gtn-flight-timers', landscape, base + '/', gtnPage('Utilities', 'Flight Timers'), gtnUnit);
    await shoot('gtn-fuel-planning', landscape, base + '/', gtnPage('Utilities', 'Fuel Planning'), gtnUnit);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });
