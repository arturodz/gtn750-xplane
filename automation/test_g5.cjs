// Uses live, read-only simulator telemetry. Intercept control writes to preserve the flight.
const assert = require('node:assert/strict');
const {chromium} = require('playwright-core');
(async () => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? {executablePath:process.env.CHROME_PATH} : {channel:'chrome'});
  try {
    const page = await browser.newPage({viewport:{width:440,height:956},hasTouch:true});
    // Tests never reach the simulator: refuse control writes unless a later route in the test handles them.
    await page.route('**/control',r=>r.fulfill({status:403}));
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    // The bridge is open on the local network by default; start as an unpaired device on a --require-key bridge.
    await page.route('**/g5-state',async r=>{const res=await r.fetch();await r.fulfill({response:res,json:{...await res.json(),paired:false}});});
    await page.goto('http://localhost:8750/g5');
    await page.waitForFunction(() => document.querySelector('output').hidden);
    assert.match(await page.locator('#connection').innerText(),/Read only/);
    const markings=await page.evaluate(()=>{
      const drawn=[];
      const paint=CanvasRenderingContext2D.prototype.fillText;
      CanvasRenderingContext2D.prototype.fillText=function(text,...args){drawn.push(text);paint.call(this,text,...args);};
      try {attitude({...last,speed:68,speeds:{Vr:55,Vx:62,Vg:68,Vy:74,Vs1:48,Vso:40,Vfe:85,Vno:129,Vne:163}});}
      finally {CanvasRenderingContext2D.prototype.fillText=paint;}
      return drawn;
    });
    assert(['R','X','G','Y'].every(mark=>markings.includes(mark)));
    const directors=await page.evaluate(()=>{
      const canvas=document.querySelector('#att'), context=canvas.getContext('2d');
      return [0,1].map(FD=>{
        attitude({...last,FD,pitch:0,roll:0,fdPitch:5,fdRoll:10,vsi:700});
        const pixels=context.getImageData(0,0,canvas.width,canvas.height).data;
        let count=0;
        for(let i=0;i<pixels.length;i+=4) if(pixels[i]===231 && pixels[i+1]===27 && pixels[i+2]===218) count++;
        return count;
      });
    });
    assert.equal(directors[0],0);assert(directors[1]>20);
    const positions=await page.evaluate(()=>{
      const canvas=document.createElement('canvas');canvas.width=360;canvas.height=250;
      const c=canvas.getContext('2d');
      return [-30,-5,0,5,30].map(slip=>{
        c.clearRect(0,0,360,250);slipBall(c,slip);
        const row=c.getImageData(0,224,360,1).data;
        const pixels=[];
        for(let x=0;x<360;x++) if(row[x*4]>170 && row[x*4]===row[x*4+1] && ![166,167,192,193].includes(x) && row[x*4+3]===255) pixels.push(x);
        return Math.round((pixels[0]+pixels.at(-1)+1)/2);
      });
    });
    assert.deepEqual(positions,[216,198,180,162,144]);
    for (const portrait of [true,false]) {
      if (!portrait) await page.setViewportSize({width:956,height:440});
      const att = await page.locator('#att').boundingBox();
      const hsi = await page.locator('#hsi').boundingBox();
      const bezel=await page.locator('.frame').first().boundingBox();
      assert(Math.abs(bezel.width/bezel.height-682/719)<0.005);
      assert(Math.abs(att.width/att.height-562/424)<0.005);
      assert(att.width>bezel.width*.94 && hsi.height>100);
      assert(portrait ? hsi.y >= att.y + att.height : hsi.x >= att.x + att.width);
      assert(hsi.x+hsi.width <= page.viewportSize().width && hsi.y+hsi.height <= page.viewportSize().height);
    }
    const frame=page.locator('.frame').first(), knob=frame.locator('.knob'), power=frame.locator('.power');
    let sent;
    await page.route('**/control',r=>{sent=r.request().postDataJSON();return r.fulfill({status:204});});
    await knob.tap();assert(await frame.getByRole('button',{name:'Baro',exact:true}).isDisabled());
    await frame.getByRole('button',{name:'Back',exact:true}).tap();
    assert.equal(await frame.locator('aside').innerText(),'');
    assert.match(await page.locator('#connection').innerText(),/Read only/);
    await page.locator('#connection').tap();assert(await page.getByRole('dialog').isVisible());
    await page.getByRole('button',{name:'Close'}).tap();
    await page.evaluate(()=>localStorage.setItem('panelKey','test'));
    const pairedState=await page.evaluate(()=>({...last,paired:true,bug:180}));
    await page.route('**/g5-state',r=>r.fulfill({json:pairedState}));
    await page.waitForFunction(()=>last?.paired);
    await knob.tap();await frame.getByRole('button',{name:'Heading',exact:true}).tap();
    for(const digit of '045')await page.locator('#quickKeys').getByRole('button',{name:digit,exact:true}).tap();
    await page.locator('#quickSet').tap();await page.waitForFunction(()=>!document.querySelector('#quickPad').open);
    assert.equal(sent.action,'bug');assert.equal(sent.value,45);pairedState.bug=45;
    await page.waitForFunction(()=>last.bug===45);await knob.tap();
    await frame.getByRole('button',{name:'Heading',exact:true}).tap();
    assert.equal(await page.locator('#quickValue').innerText(),'045°');await page.locator('#quickCancel').tap();sent=undefined;
    await knob.tap(); await knob.press('ArrowRight'); await knob.tap();
    assert.equal(await frame.locator('aside').getAttribute('data-field'),'Altitude');
    const initial=await frame.locator('aside').getAttribute('aria-label');
    await knob.press('ArrowUp');
    assert.equal(await frame.locator('aside').getAttribute('aria-label'),'Altitude '+(Number(initial.split(/\s+/)[1])+100)+' FT');
    // Knob turns reach the aircraft while turning; pressing only closes the field.
    await page.waitForTimeout(150);assert.equal(sent.action,'altitude');
    assert.equal(await frame.locator('aside').innerText(),'');
    await knob.tap();
    await page.waitForFunction(()=>!document.querySelector('.glass aside').dataset.field);
    assert.equal(sent.action,'altitude');
    const box=await knob.boundingBox(), x=box.x+box.width/2,y=box.y+box.height/2;
    await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x,y-20);await page.mouse.up();
    await page.waitForFunction(()=>!document.querySelector('.glass aside').dataset.field);
    assert.equal(sent.action,'baro_hundredths');
    await power.tap();await knob.press('ArrowDown');
    assert.match(await frame.locator('aside').innerText(),/95%/);
    await power.tap();assert.match(await frame.locator('aside').innerText(),/Auto/);
    await knob.tap();
    const pb=await power.boundingBox();
    await page.mouse.move(pb.x+pb.width/2,pb.y+pb.height/2);await page.mouse.down();
    await page.locator('.frame.off').waitFor();await page.mouse.up();
    assert.equal(await page.locator('.frame.off').count(),1);await power.tap();
    assert.equal(await page.locator('.frame.off').count(),0);
    const hsi=page.locator('.frame').nth(1), lowerKnob=hsi.locator('.knob');
    const source={...await page.evaluate(()=>last),CDI:2,seq:0};
    await page.route('**/g5-state',r=>r.fulfill({json:source}));
    await page.waitForFunction(()=>last.CDI===2 && last.seq===0);
    await lowerKnob.tap();
    assert.equal(await hsi.getByRole('button',{name:'Course',exact:true}).count(),0);
    source.CDI=0;source.obs=44;source.deviation=-0.25;
    await page.route('**/control',async r=>{
      const cmd=r.request().postDataJSON();
      if(cmd.action!=='course')return r.fallback();
      sent=cmd;
      source.obs=cmd.value;
      source.deviation=(cmd.value-45)*0.25;
      await r.fulfill({status:204});
    });
    await hsi.getByRole('button',{name:'Course',exact:true}).tap();
    await lowerKnob.press('ArrowUp');
    await page.waitForFunction(()=>last.obs===45 && last.deviation===0);
    await lowerKnob.press('ArrowUp');
    await page.waitForFunction(()=>last.obs===46 && last.deviation>0);
    await lowerKnob.press('ArrowDown');
    await page.waitForFunction(()=>last.obs===45 && last.deviation===0);
    assert.equal(sent.action,'course');assert.equal(sent.value,45);
    assert.equal(await hsi.locator('aside').innerText(),'Ajustar CRS 045°');
    await hsi.getByRole('button',{name:'Quick entry CRS'}).tap();
    assert.equal(await page.locator('#quickValue').innerText(),'045°');
    await page.locator('#quickSet').tap();
    await page.waitForFunction(()=>!document.querySelector('[data-field]'));assert.equal(sent.action,'course');assert.equal(sent.value,45);
    // On a VOR the knob turns the course straight away, without the menu.
    await lowerKnob.press('ArrowUp');
    await page.waitForFunction(()=>last.obs===46);assert.equal(sent.action,'course');
    await page.waitForFunction(()=>!document.querySelector('[data-field]'),null,{timeout:8000});
    // A drag across the HSI card turns the course too: 8 px per degree.
    const card=await hsi.locator('.glass').boundingBox(),cy=card.y+card.height/2;
    await page.mouse.move(card.x+card.width/2,cy);await page.mouse.down();
    for(let dx=4;dx<=24;dx+=4)await page.mouse.move(card.x+card.width/2+dx,cy);
    await page.mouse.up();
    await page.waitForFunction(()=>last.obs===49);assert.equal(sent.action,'course');
    await page.waitForFunction(()=>!document.querySelector('[data-field]'),null,{timeout:8000});
    source.CDI=2;source.seq=1;
    await lowerKnob.tap();await hsi.getByRole('button',{name:'OBS',exact:true}).tap();
    await lowerKnob.press('ArrowUp');await lowerKnob.tap();
    await page.waitForFunction(()=>!document.querySelector('[data-field]'));assert.equal(sent.action,'gps_obs');
    await lowerKnob.tap();await hsi.getByRole('button',{name:'PFD',exact:true}).tap();
    await lowerKnob.tap();await hsi.getByRole('button',{name:'Baro',exact:true}).tap();
    assert.equal(await hsi.locator('aside').getAttribute('data-field'),'Baro');
    await page.unroute('**/g5-state');
    await page.route('**/g5-state', route => route.fulfill({json:{}}));
    await page.getByText('No data from X-Plane').waitFor();
    await page.unroute('**/g5-state');
    await page.waitForFunction(() => document.querySelector('output').hidden);
    assert.deepEqual(errors,[]);
    console.log('Dual G5 live telemetry, layout, disconnect and recovery passed.');
  } finally { await browser.close(); }
})().catch(error => {console.error(error);process.exitCode=1;});
