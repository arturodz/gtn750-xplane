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

(async () => {
  fs.mkdirSync(out, {recursive:true});
  const browser = await chromium.launch(process.env.CHROME_PATH ? {executablePath:process.env.CHROME_PATH} : {channel:'chrome'});
  const shoot = async (name, viewport, url, prepare = async () => {}) => {
    const context = await browser.newContext({viewport, deviceScaleFactor:1.5, hasTouch:true});
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await prepare(page, 'before');
    await page.goto(url);
    await page.waitForTimeout(1500);  // The pages poll the plugin, so the network never goes idle.
    await prepare(page, 'after');
    await page.waitForTimeout(2500);
    await page.screenshot({path:path.join(out, name + '.png')});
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
  try {
    await shoot('gtn-tablet-landscape', landscape, base + '/', gtnMap);
    await shoot('gtn-tablet-portrait', portrait, base + '/', gtnMap);
    await shoot('g5-phone', phone, base + '/g5');
    await shoot('radios-tablet-landscape', landscape, base + '/avionics', async (page, step) => {
      if (step === 'after') await page.getByRole('button', {name:'Transponder ALT'}).click();
    });
    await shoot('single-engine-tablet-landscape', landscape, base + '/single-engine');
    await shoot('engines-tablet-landscape', landscape, twin + '/engines');
    await shoot('panel-switcher', landscape, base + '/single-engine', async (page, step) => {
      if (step === 'after') await page.getByRole('button', {name:'Switch panel'}).click();
    });
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });
