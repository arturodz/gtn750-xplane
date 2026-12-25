// The GTN map in an older browser and on a bad connection, on the plugin's test server (port 8750). Older Firefox has
// no roundRect, at() or Object.hasOwn: the first waypoint label stopped the position updates for good and left the map
// on the practice airport. Read only.
const assert = require('node:assert/strict');
const {chromium} = require('playwright-core');
(async () => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? {executablePath:process.env.CHROME_PATH} : {channel:'chrome'});
  try {
    const page = await browser.newPage({viewport:{width:1280,height:800},hasTouch:true});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', m => {if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text());});
    await page.addInitScript(() => {
      delete CanvasRenderingContext2D.prototype.roundRect; delete Array.prototype.at; delete String.prototype.at; delete Object.hasOwn;
    });
    // Next to MPDA, so the labels of its approach are on the map.
    let online = true, polls = 0;
    await page.route('**/position', route => {
      polls++;
      return online ? route.fulfill({json:{lat:8.389,lon:-82.436,heading:0,feet:30}}) : route.fulfill({status:503});
    });
    const fix = () => page.evaluate('positionFix && positionFix.lat');
    const map = () => page.locator('#movingMap').evaluate(c => c.toDataURL());
    await page.goto('http://localhost:8750/');
    await page.getByRole('button',{name:'Map',exact:true}).tap();
    const labels = await page.evaluate(`(()=>{let n=0;const P=CanvasRenderingContext2D.prototype,f=P.roundRect;P.roundRect=function(...a){n++;return f.apply(this,a);};drawMap();P.roundRect=f;return n;})()`);
    assert(labels > 0, 'a waypoint label is drawn');
    assert.equal(await fix(), 8.389);

    // A short gap keeps the last position.
    online = false; await page.waitForTimeout(1500);
    assert.equal(await fix(), 8.389);
    // A long one says so, instead of showing another place.
    await page.waitForFunction('positionFix === null', null, {timeout:8000});
    const lost = await map();
    await page.evaluate('drawMap()');
    assert.equal(await map(), lost);
    const pixels = await page.locator('#movingMap').evaluate(c => {
      const {data} = c.getContext('2d').getImageData(0, 0, c.width, c.height);let black = 0, yellow = 0;
      for (let i = 0; i < data.length; i += 4) {if (data[i] + data[i+1] + data[i+2] < 30) black++;if (data[i] > 200 && data[i+1] > 170 && data[i+2] < 60) yellow++;}
      return {black:black / (data.length / 4), yellow};
    });
    assert(pixels.black > .9 && pixels.yellow > 100, JSON.stringify(pixels));

    // It comes back by itself.
    online = true; await page.waitForFunction('positionFix !== null', null, {timeout:3000});
    const before = polls; await page.waitForTimeout(1500);
    assert(polls - before >= 3, 'position updates continue');
    assert.deepEqual(errors, []);
    console.log('Old browser and lost position passed.');
  } finally { await browser.close(); }
})().catch(error => {console.error(error);process.exit(1);});
