const {chromium}=require('playwright-core');const fs=require('fs');const path=require('path');
(async()=>{
  const S=JSON.parse(fs.readFileSync(process.argv[2]));const out=path.resolve(process.argv[3]);const fonts=process.argv[4];
  const b=await chromium.launch({executablePath:process.env.CHROME_PATH});const p=await b.newPage();
  for(const [name,[w,h,body]] of Object.entries(S)){
    await p.setViewportSize({width:w,height:h});
    const html=`<html><head><style>@font-face{font-family:"DejaVu Sans Condensed";src:url("file://${fonts}/DejaVuSansCondensed.ttf")}@font-face{font-family:"DejaVu Sans Condensed";font-weight:bold;src:url("file://${fonts}/DejaVuSansCondensed-Bold.ttf")}</style></head><body style="margin:0;background:transparent"><svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" style="display:block">${body}</svg></body></html>`;
    fs.writeFileSync(out+'/_t.html',html);await p.goto('file://'+out+'/_t.html');await p.evaluate(()=>document.fonts.ready);
    await p.screenshot({path:`${out}/${name}.png`,omitBackground:true,clip:{x:0,y:0,width:w,height:h}});
  }
  await b.close();
})();
