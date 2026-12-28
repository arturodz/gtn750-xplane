'use strict';
const white='#fff',cyan='#49e8ff',pink='#ff5df0',green='#71fa75',rad=Math.PI/180;
const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
const heading=v=>String((Math.round(v)%360+360)%360||360).padStart(3,'0')+'°';
function surface(id){
  const el=document.getElementById(id),c=el.getContext('2d'),w=Math.round(el.clientWidth*devicePixelRatio),h=Math.round(el.clientHeight*devicePixelRatio);
  if(el.width!==w||el.height!==h){el.width=w;el.height=h;}
  c.setTransform(w/360,0,0,h/250,0,0);c.fillStyle='#050708';c.fillRect(0,0,360,250);return c;
}
function line(c,x,y,X,Y,color=white,width=2){
  c.beginPath();c.moveTo(x,y);c.lineTo(X,Y);c.strokeStyle=color;c.lineWidth=width;c.stroke();
}
function label(c,s,x,y,size=15,color=white,align='center'){
  c.fillStyle=color;c.font='bold '+size+'px Arial';c.textAlign=align;c.textBaseline='middle';c.fillText(s,x,y);
}
function box(c,x,y,w,h,color='#101316'){c.fillStyle=color;c.fillRect(x,y,w,h);}
function tape(c,x,value,step,scale,speeds){
  c.save();c.beginPath();c.rect(x,31,60,183);c.clip();
  box(c,x,31,60,183,'rgba(25,35,70,.35)');
  const left=x<100;
  for(let n=Math.floor((value-100/scale)/step)*step;n<=value+100/scale;n+=step){
    if(left&&n<0)continue;
    const y=132-(n-value)*scale;
    line(c,left?x+50:x,y,left?x+60:x+9,y,white,1.5);
    if(Math.abs(y-132)>22)label(c,n,x+(left?28:34),y,14);
  }
  if (left && speeds) {
    const y=kias=>132-(kias-value)*scale;
    for (const [low,high,color,offset] of [
      [speeds.Vs1,speeds.Vno,'#44cb63',54],[speeds.Vno,speeds.Vne,'#ffd542',54],
      [speeds.Vso,speeds.Vfe,white,58]
    ]) if (low>0 && high>low) box(c,x+offset,y(high),3,y(low)-y(high),color);
    if (speeds.Vne>0) box(c,x+45,y(speeds.Vne)-2,15,4,'#ff393d');
  }
  // Readout with rolling low-order digits, as on the instrument.
  const shown=Math.max(left?0:-9999,value);
  box(c,x,118,60,29,'#050607');
  if(left){
    box(c,x+34,110,16,45,'#050607');
    label(c,Math.floor(shown/10)||'',x+34,133,20,white,'right');drum(c,x+34,110,16,45,shown,1,10,1,20);
  }else{
    box(c,x+37,112,23,41,'#050607');
    const feet=Math.abs(shown),hundreds=Math.floor(feet/100);  // below sea level: a minus sign, then the same digits
    label(c,shown<0?'-'+(hundreds||''):hundreds,x+37,133,19,white,'right');drum(c,x+37,112,23,41,feet,20,100,2,14);
  }
  c.strokeStyle='#8a9096';c.lineWidth=1;c.strokeRect(x+.5,118.5,59,28);
  c.restore();
}
function drum(c,x,y,w,h,value,step,mod,pad,size){
  c.save();c.beginPath();c.rect(x,y,w,h);c.clip();
  const base=Math.floor(value/step)*step,frac=(value-base)/step,pitch=size*1.05;
  for(let k=-1;k<=2;k++){
    const n=((base+k*step)%mod+mod)%mod;
    label(c,String(n).padStart(pad,'0'),x+w/2,y+h/2+1-(k-frac)*pitch,size);
  }
  c.restore();
}
const wrap180=d=>((d+540)%360)-180;
// Heading rate from successive samples; X-Plane's turn-rate dataref is needle deflection, not °/s.
let turnRate=0,rateSample;
function sampleTurnRate(s){
  if(rateSample && s.sampleTime>rateSample.t){
    const rate=wrap180(s.senseHdg-rateSample.h)/(s.sampleTime-rateSample.t);
    if(Math.abs(rate)<30)turnRate+=(rate-turnRate)*.25;
  }
  if(!rateSample || s.sampleTime!==rateSample.t)rateSample={t:s.sampleTime,h:s.senseHdg};
}
function slipBall(c,slip){
  // The C172 instrument moves left for positive X-Plane slip_deg.
  const deflection=clamp(-slip/10,-1,1);
  const x=180+deflection*36,y=224;
  c.save();
  // Preserve the physical circle on displays with different pixel densities.
  const transform=c.getTransform();
  c.translate(0,y);c.scale(1,transform.a/transform.d);c.translate(0,-y);
  for(const mark of [167,193]){
    line(c,mark,212,mark,236,'#202020',4);line(c,mark,213,mark,235,'#ddd',2);
  }
  const shade=c.createRadialGradient(x-2,y-2,1,x,y,10.7);
  shade.addColorStop(0,'#fff');shade.addColorStop(.63,'#e6e6e6');shade.addColorStop(.9,'#bdbdbd');shade.addColorStop(1,'#666');
  c.beginPath();c.arc(x,y,10.7,0,Math.PI*2);c.fillStyle=shade;c.fill();
  c.strokeStyle='#292929';c.lineWidth=1.5;c.stroke();c.restore();
}
function wings(c,width,depth,color){
  for(const side of [-1,1]){
    c.beginPath();c.moveTo(0,0);if(color==='#e71bda') c.lineTo(side*width,depth*.55);
    c.lineTo(side*width,depth);c.lineTo(side*(width-15),depth);
    c.closePath();c.fillStyle=color;c.fill();c.strokeStyle='#211e16';c.lineWidth=1.5;c.stroke();
  }
}
function verticalSpeed(c,fpm){
  const mid=132, span=72;
  box(c,339,32,21,194,'rgba(23,31,60,.55)');
  for(let n=-1500;n<=1500;n+=500){
    const y=mid-n/1500*span;
    line(c,355,y,360,y,white,1);if(n)label(c,Math.abs(n)/100,351,y,8);
  }
  const y=mid-clamp(fpm/1500,-1,1)*span;
  box(c,356,Math.min(mid,y),4,Math.abs(mid-y),pink);
  label(c,'▸',354,y,12,white);
  box(c,314,216,46,13);label(c,(fpm>5?'+':'')+Math.round(fpm/10)*10,337,223,10);
}
function headingTape(c,hdg,bug){
  for(let d=Math.floor(hdg)-21;d<=hdg+21;d++){
    const x=180+(d-hdg)*4;
    line(c,x,35,x,d%5===0?29:33,white,1);
    if(d%10===0)label(c,((d%360)+360)%360,x,23,8);
  }
  if(Number.isFinite(bug)){
    const x=180+clamp(wrap180(bug-hdg),-21,21)*4;
    box(c,x-5,29,4,6,cyan);box(c,x+1,29,4,6,cyan);
  }
  box(c,160,16,40,15,'#101010');label(c,heading(hdg),180,23,14);
}
function attitude(s,id='att'){
  const c=surface(id);
  c.save();c.translate(180,132);c.rotate(-s.roll*rad);c.translate(0,s.pitch*3.6);
  box(c,-900,-1200,1800,1200,'#40589a');box(c,-900,0,1800,1200,'#805124');line(c,-900,0,900,0);
  c.save();
  c.beginPath();c.rect(-85,-78-s.pitch*3.6,170,132);c.clip();
  for(let pitch=-80;pitch<=80;pitch+=5){
    if(!pitch)continue;
    const y=-pitch*3.6,w=pitch%10?13:28;line(c,-w,y,w,y);
    if(!(pitch%10)){label(c,Math.abs(pitch),-w-13,y,11);label(c,Math.abs(pitch),w+13,y,11);}
  }
  c.restore();c.restore();
  c.save();c.translate(180,132);
  c.beginPath();c.arc(0,0,91,-150*rad,-30*rad);c.strokeStyle=white;c.lineWidth=1.3;c.stroke();
  for(const d of [-60,-45,-30,-20,-10,10,20,30,45,60]){
    c.save();c.rotate(d*rad);line(c,0,-91,0,d%30===0?-104:-98);c.restore();
  }
  c.rotate(-s.roll*rad);label(c,'▲',0,-81,15);c.restore();
  c.save();c.translate(180,132);
  if(s.FD){
    c.save();c.translate(0,clamp(s.pitch-s.fdPitch,-15,15)*3.6);
    c.rotate(clamp(s.fdRoll-s.roll,-45,45)*rad);wings(c,66,24,'#e71bda');c.restore();
  }
  wings(c,51,25,'#ffdf1f');c.restore();
  for(const x of [77,246])line(c,x,132,x+32,132,'#ffd321',4);
  tape(c,0,s.speed,10,2.8,s.speeds);
  if(s.speeds) for(const [key,mark] of [['Vr','R'],['Vx','X'],['Vg','G'],['Vy','Y']]){
    if(!(s.speeds[key]>0))continue;
    const y=132-(s.speeds[key]-s.speed)*2.8;
    if(y<37 || y>208)continue;
    box(c,61,y-6,12,12,'#0b0d0f');label(c,mark,67,y,11,cyan);
  }
  tape(c,279,s.senseAlt,100,.34);
  verticalSpeed(c,s.vsi);
  headingTape(c,s.senseHdg,s.bug);
  // Selected-altitude bug rides the tape and parks at its end when off scale.
  const bugY=clamp(132-(s.altitude-s.senseAlt)*.34,38,208);
  box(c,279,bugY-9,5,6,cyan);box(c,279,bugY+3,5,6,cyan);box(c,279,bugY-9,2,18,cyan);
  c.beginPath();c.moveTo(174,33);c.lineTo(186,33);c.lineTo(180,42);c.closePath();
  c.fillStyle=white;c.fill();c.strokeStyle='#182033';c.lineWidth=1;c.stroke();
  box(c,0,0,360,15,'#0a0a0a');
  if(s.FD || s.AP){
    const lateral={0:'ROL',1:'HDG',2:s.CDI>=2?'GPS':'NAV',13:'GPS',14:'HDG',18:'TRK'};
    const vertical={3:'PIT',4:'VS',5:'IAS',6:'ALT',8:s.CDI>=2?'GP':'GS',9:'VPTH',10:'GA'};
    label(c,lateral[s.lateralMode]||'',84,8,12,green);
    label(c,[s.AP?'AP':'FD',s.yawDamper?'YD':''].filter(Boolean).join(' '),176,8,12,green);
    label(c,vertical[s.verticalMode]||'',255,8,12,green);
  }
  box(c,0,16,60,17);label(c,'TAS '+Math.round(s.tas),30,25,13);
  box(c,279,16,81,17);label(c,Math.round(s.altitude),320,25,14,cyan);
  if(s.hasCourse){
    box(c,120,194,120,15,'#241f1be6');
    for(const dx of [-46,-23,23,46]){
      c.beginPath();c.arc(180+dx,201,3,0,Math.PI*2);c.lineWidth=1;c.strokeStyle=white;c.stroke();
    }
    line(c,180,195,180,207,white,1);
    label(c,s.CDI>=2?'▲':'◆',180+clamp(s.deviation,-2.5,2.5)*23,201,14,s.CDI>=2?pink:green);
  }
  if(s.hasGlide){
    const x=271,mid=132;
    box(c,x-6,mid-44,12,88,'#181a1ec9');
    for(const offset of [-34,-17,17,34]){
      c.beginPath();c.arc(x,mid+offset,2.5,0,Math.PI*2);c.lineWidth=1;c.strokeStyle=white;c.stroke();
    }
    line(c,x-6,mid,x+6,mid,white,1);
    label(c,'◆',x,mid+clamp(s.glide,-2.5,2.5)*17,13,s.CDI>=2?pink:green);
  }
  // Turn-rate bar; ticks mark standard rate (3°/s) each way.
  for(const x of [150,210])line(c,x,207,x,214,white,1.5);
  const bar=clamp(turnRate,-4,4)*10;
  box(c,Math.min(180,180+bar),209,Math.abs(bar),3,pink);
  slipBall(c,s.slip);
  box(c,0,231,63,19);label(c,'GS',4,241,12,white,'left');label(c,Math.round(s.senseGs*1.94384),59,241,16,pink,'right');
  box(c,279,231,81,19);label(c,s.baro.toFixed(2),320,241,16,cyan);
}
function compass(s,id='hsi'){
  const c=surface(id),cx=180,cy=129,r=104,src=['VLOC 1','VLOC 2','GPS 1','GPS 2'][s.CDI]||'—';
  const gps=s.CDI===2||s.CDI===3,col=gps?pink:green,crs=gps?(s.seq===1 && s.CDI===2?s.gpsObs:s.gpsCourse):s.obs;
  c.save();c.translate(cx,cy);
  for(let d=0;d<360;d+=5){
    const a=(d-s.senseHdg)*rad,dx=Math.sin(a),dy=-Math.cos(a),len=d%30===0?11:d%10===0?7:4;
    line(c,r*dx,r*dy,(r-len)*dx,(r-len)*dy,white,1.5);
    if(d%30===0)label(c,({0:'N',90:'E',180:'S',270:'W'})[d]||d/10,dx*(r-22),dy*(r-22),16);
  }
  c.beginPath();c.arc(0,0,57,0,Math.PI*2);c.lineWidth=1;c.strokeStyle="#838990";c.stroke();
  if(s.senseGs>5 && Number.isFinite(s.track)){
    // Ground-track marker on the compass card.
    c.save();c.rotate((s.track-s.senseHdg)*rad);c.beginPath();
    c.moveTo(0,-r+1);c.lineTo(4,-r-5);c.lineTo(0,-r-11);c.lineTo(-4,-r-5);c.closePath();c.fillStyle=pink;c.fill();c.restore();
  }
  c.save();c.rotate((s.bug-s.senseHdg)*rad);line(c,-7,-r-3,0,-r+3,cyan,4);line(c,0,-r+3,7,-r-3,cyan,4);c.restore();
  c.save();c.rotate((crs-s.senseHdg)*rad);
  for(const x of [-48,-24,24,48]){c.beginPath();c.arc(x,0,2.3,0,2*Math.PI);c.strokeStyle=white;c.lineWidth=1.5;c.stroke();}
  if(s.hasCourse){
    line(c,0,-92,0,-60,col,3);line(c,0,60,0,98,col,3);
    c.beginPath();c.moveTo(0,-97);c.lineTo(8,-79);c.lineTo(0,-84);c.lineTo(-8,-79);c.closePath();c.fillStyle=col;c.fill();
    if(s.toFrom===1 || s.toFrom===2){
      const direction=s.toFrom===1?-1:1;
      c.beginPath();c.moveTo(7,30*direction);c.lineTo(13,18*direction);c.lineTo(1,18*direction);
      c.closePath();c.fill();
    }
    const off=clamp(s.deviation,-2.5,2.5)*24;line(c,off,-52,off,52,col,3);
  }
  c.restore();
  c.beginPath();c.moveTo(0,-16);
  for(const [x,y] of [[2,-11],[2,-4],[13,3],[13,6],[2,3],[2,11],[6,14],[6,16],[0,14],[-6,16],[-6,14],[-2,11],[-2,3],[-13,6],[-13,3],[-2,-4],[-2,-11]]) c.lineTo(x,y);
  c.closePath();c.fillStyle=white;c.fill();c.restore();
  label(c,'▼',cx,34,16,'#ffe14a');label(c,heading(s.senseHdg),cx,15,24);label(c,'WIND',8,10,10,white,'left');label(c,heading(s.windHeading)+' '+Math.round(s.windSpeed)+' KT',8,24,12,white,'left');
  const receiver=s.CDI===0?'nav1':s.CDI===1?'nav2':null;
  const nm=receiver?(s[receiver+'HasDme']?s[receiver+'DmeNm']:null):(s.CDI===2 && s.distance>0?s.distance:null);
  label(c,receiver?'DME NM':'DIST NM',352,10,10,white,'right');
  label(c,Number.isFinite(nm)&&nm>=0?nm.toFixed(1):'—',352,26,17,col,'right');
  label(c,src,8,208,14,col,'left');label(c,(gps?(s.seq===1?'OBS ':'DTK '):'CRS ')+heading(crs),8,228,13,col,'left');label(c,heading(s.bug),352,241,17,cyan,'right');
  label(c,s.hasCourse?(['','TO','FROM'][s.toFrom]||''):'CDI unavailable',352,215,13,s.hasCourse?col:'#ffd15a','right');
  if(s.hasGlide){line(c,335,85,335,183,'#999');const y=134+clamp(s.glide,-2.5,2.5)*18;label(c,'◆',335,y,16,col);}
}
const instruments = [];
const fieldKeys = {Heading:'bug',Altitude:'altitude',Course:'obs',OBS:'gpsObs',Baro:'baro'};
let last,updated=0,lastWrite=0;
const status=document.querySelector('output');
const connection=document.getElementById('connection');
const pairHelp=document.getElementById('pairHelp');
connection.onclick=()=>{
  document.getElementById('pairInfo').textContent=last?.paired
    ? 'Controls are enabled in this tab.'
    : 'To enable the knobs, open http://localhost:8750/pair-g5 in a browser on the PC running X-Plane, then open the private address it shows on this phone.';
  pairHelp.showModal();
};
function refresh(){
  if(last && performance.now()-updated<2200){for(const draw of instruments) draw();status.hidden=true;}
  else {connection.textContent='X-Plane connection';surface('att');surface('hsi');status.textContent='No data from X-Plane';status.hidden=false;}
}
async function poll(){
  if(!document.hidden){
    try{
      const requested=performance.now();
      const r=await fetch('/g5-state',{headers:{'X-Panel-Key':panelPairing.key()||''},cache:'no-store',signal:AbortSignal.timeout(1800)});
      if(!r.ok)throw Error();const s=await r.json();
      // Without these there is no display. X-Plane may leave out any other value (null): its own part of the display goes.
      if(!['senseAlt','senseHdg','bug','altitude','CDI','pitch','roll','speed','baro','obs','gpsCourse'].every(k=>Number.isFinite(s?.[k])))throw Error();
      const missing=(...keys)=>keys.some(k=>!Number.isFinite(s[k]));
      if(missing('deviation','toFrom'))s.hasCourse=0;
      if(missing('glide'))s.hasGlide=0;
      if(missing('fdPitch','fdRoll'))s.FD=0;
      for(const k of ['vsi','slip','deviation','hasCourse','toFrom','glide','hasGlide','tas','senseGs','oat','FD','AP','fdPitch','fdRoll','lateralMode','verticalMode','yawDamper','windHeading','windSpeed','distance'])if(missing(k))s[k]=0;
      if(requested<lastWrite)return setTimeout(poll,0);
      last=s;updated=performance.now();sampleTurnRate(s);
      if(s.paired)connection.classList.remove('hint');
      connection.textContent=s.paired?'Controls enabled · X-Plane':'Read only · X-Plane';
    }catch{}
    refresh();
  }
  setTimeout(poll,document.hidden || !last ? 200 : 50);
}
window.addEventListener('resize',refresh);poll();

const quickPad=document.getElementById('quickPad'),quickSet=document.getElementById('quickSet');
let quickDigits='',quickBaro=false,quickReplace=false;
function refreshPad(){
  const n=Number(quickDigits);
  document.getElementById('quickValue').textContent=quickBaro
    ? quickDigits.padEnd(4,'_').replace(/^(..)/,'$1.')+' inHg'
    : (quickDigits||'___')+'°';
  quickSet.disabled=quickBaro ? quickDigits.length!==4 || n<2200 || n>3299 : !quickDigits || n>360;
}
for(const key of ['1','2','3','4','5','6','7','8','9','⌫','0']){
  const b=document.createElement('button');b.textContent=key;
  if(key==='⌫')b.setAttribute('aria-label','Delete digit');
  b.onclick=()=>{
    if(key==='⌫')quickDigits=quickDigits.slice(0,-1);
    else if(quickReplace || quickDigits.length<(quickBaro?4:3))quickDigits=(quickReplace?'':quickDigits)+key;
    quickReplace=false;refreshPad();
  };
  document.getElementById('quickKeys').append(b);
}
document.getElementById('quickCancel').onclick=()=>quickPad.close();

for (const frame of document.querySelectorAll('.frame')) {
  const knob=frame.querySelector('.knob'), power=frame.querySelector('.power');
  const glass=frame.querySelector('.glass'), display=glass.querySelector('aside');
  const canvas=glass.querySelector('canvas');
  let adi=canvas.id==='att';
  const edits={};
  let mode='normal', menu=[], index=0, field, value, brightness=100, automatic=true;
  let hold, held=false, start, previousAngle, remainder, moved, circular, busy=false;
  let sentValue=null, closeWhenSent=false, idle, lastTurn=0;

  function clearEdit() {
    delete edits[fieldKeys[field]];
    delete display.dataset.field;
    display.classList.remove('supplemental');
    display.removeAttribute('aria-label');
  }
  function close() { clearTimeout(idle);clearEdit();mode='normal';display.textContent='';refresh(); }
  function courseItem(){
    if(last?.CDI<2)return 'Course';
    if(last?.CDI===2 && last.seq===1)return 'OBS';
    return null;
  }
  function menuItems() {
    if(adi)return ['Back','Heading','Altitude','Baro','HSI'];
    return ['Back','Heading',courseItem(),'Altitude','PFD'].filter(Boolean);
  }
  function showMenu() {
    display.replaceChildren(...menu.map((item,i)=>{
      const button=document.createElement('button');
      button.type='button';button.textContent=item;button.setAttribute('aria-label',item);
      button.setAttribute('aria-pressed',String(i===index));
      const readout=document.createElement('small');
      const values=last?{Heading:heading(last.bug),Altitude:Math.round(last.altitude)+' ft',
        Baro:last.baro.toFixed(2),Course:heading(last.obs),OBS:heading(last.gpsObs)}:{};
      readout.textContent=values[item]||({Back:'↩',PFD:'▰',HSI:'◉'})[item]||'';
      button.append(readout);
      button.disabled=Boolean(fieldKeys[item]) && !last?.paired;
      button.onclick=()=>{
        index=i;
        if(item==='Heading')quickFields.querySelector('[aria-label="Quick entry HDG"]').click();
        else press();
      };
      return button;
    }));
  }
  const quickFields=frame.querySelector('.quickFields');
  for(const [item,title] of [['Baro','BARO'],['Heading','HDG'],['Course','CRS'],['Centre','CTR']]){
    const b=document.createElement('button');b.type='button';b.className='quick';b.textContent=title;
    b.setAttribute('aria-label',item==='Centre'?'Centre needle':'Quick entry '+title);
    quickFields.append(b);
    b.onclick=()=>{
      if(item==='Centre'){if(!busy && last?.paired)centre();return;}
      const selected=item==='Course'?courseItem():item;
      if(busy || !selected || !last?.paired || performance.now()-updated>=2200)return;
      const pending=mode==='edit' && field===selected ? value : null;
      close();
      quickBaro=selected==='Baro';
      quickDigits=String(pending ?? (quickBaro?Math.round(last.baro*100):Math.round(last[fieldKeys[selected]])||360));
      if(!quickBaro)quickDigits=quickDigits.padStart(3,'0');
      quickReplace=true;refreshPad();
      document.getElementById('quickTitle').textContent={Baro:'Barometer',Heading:'Selected heading',Course:'VLOC course',OBS:'OBS course'}[selected];
      quickSet.onclick=()=>{
        quickPad.close();
        if((item==='Course' && courseItem()!==selected) || !beginEdit(selected))return;
        setValue(quickBaro?Number(quickDigits):Number(quickDigits)%360);finishEdit();
      };
      quickPad.showModal();
    };
  }
  instruments.push(()=>{
    if(mode==='menu' && menu.join()!==menuItems().join()){
      const previous=menu[index];menu=menuItems();index=Math.max(0,menu.indexOf(previous));showMenu();
    }
    if(mode==='edit' && ['Course','OBS'].includes(field) && courseItem()!==field){
      clearEdit();mode='menu';menu=menuItems();index=1;showMenu();
    }
    const [baro,hdg,course,ctr]=quickFields.children;
    baro.hidden=!adi;hdg.hidden=adi;course.hidden=adi || !courseItem();
    ctr.hidden=course.hidden || (courseItem()==='Course' && last.CDI!==0);
    for(const b of quickFields.children)b.disabled=busy || !last.paired;
    const state={...last,...edits};
    if(adi)attitude(state,canvas.id);else compass(state,canvas.id);
  });
  function beginEdit(item) {
    if(last && !last.paired){mode='message';display.textContent='Read only · open the G5 pairing link';return false;}
    if (!last || performance.now()-updated>=2200) {display.textContent='No data from X-Plane';return false;}
    if(mode==='edit')clearEdit();
    field=item;
    value=Math.round({Heading:last.bug,Altitude:last.altitude,Course:last.obs,OBS:last.gpsObs,Baro:last.baro*100}[item]);
    sentValue=value;closeWhenSent=false;
    mode='edit';return true;
  }
  function showValue() {
    const formatted=field==='Baro'?(value/100).toFixed(2)+' IN':field==='Altitude'?value+' FT':heading(value);
    const courseEdit=field==='Course' || field==='OBS';
    // Draw the new value at once; the aircraft follows through pump().
    edits[fieldKeys[field]]=field==='Baro'?value/100:value;
    const supplemental=(adi && field==='Heading')||(!adi && field==='Altitude');
    display.textContent=courseEdit?'Set '+(field==='Course'?'CRS':'OBS')+' '+formatted:supplemental?field+' '+formatted:'';
    display.dataset.field=field;
    display.classList.toggle('supplemental',supplemental);
    display.setAttribute('aria-label',field+' '+formatted);
    clearTimeout(idle);idle=setTimeout(finishEdit,5000);
    refresh();
  }
  function pairingHint(){
    close();connection.classList.add('hint');connection.textContent='Read only · X-Plane';
  }
  // Send the newest knob value; turns made while a request is in flight collapse into the next one.
  async function pump() {
    if(busy)return;
    const key=panelPairing.key();
    if (!key) {pairingHint();return;}
    const editing=field;
    const action={Heading:'bug',Baro:'baro_hundredths',Altitude:'altitude',Course:'course',OBS:'gps_obs'}[editing];
    busy=true;
    try {
      while(mode==='edit' && field===editing && value!==sentValue){
        if (performance.now()-updated>=2200) throw Error('stale');
        const sending=value;
        const response=await fetch('/control',{method:'POST',headers:{'Content-Type':'application/json','X-Panel-Key':key},
          body:JSON.stringify({action,value:sending}),signal:AbortSignal.timeout(4000)});
        if (response.status===403) {pairingHint();return;}
        if (!response.ok) throw Error();
        sentValue=sending;lastWrite=performance.now();
        last[fieldKeys[editing]]=editing==='Baro'?sending/100:sending;
      }
      if(closeWhenSent && mode==='edit' && field===editing)close();
    } catch(e) {clearTimeout(idle);clearEdit();mode='message';display.textContent=e.message==='stale'?'No data from X-Plane':'Check the setting in X-Plane';}
    finally {busy=false;closeWhenSent=false;}
  }
  function finishEdit(){
    if(mode!=='edit')return;
    if(!busy && value===sentValue)close();
    else {closeWhenSent=true;pump();}
  }
  function setValue(next){
    value=next;sentValue=null;showValue();pump();
  }
  function turn(steps,precise=false) {
    if (frame.classList.contains('off')) return;
    if (mode==='light') {
      automatic=false;brightness=clamp(brightness+steps*5,5,100);
      glass.style.filter='brightness('+brightness+'%)';display.textContent='Backlight  '+brightness+'%';
    } else if (mode==='menu') {
      index=(index+steps%menu.length+menu.length)%menu.length;showMenu();
    } else {
      if (mode!=='edit' && !beginEdit(adi?'Baro':courseItem()||'Heading')) return;
      // A quick spin covers large heading and course changes; slow turns stay at one degree.
      const now=performance.now(),fast=!precise && now-lastTurn<45;lastTurn=now;
      if (field==='Baro') value=clamp(value+steps,2200,3299);
      else if (field==='Altitude') value=clamp(value+steps*100,-1000,99999);
      else value=((value+steps*(fast?4:1))%360+360)%360;
      showValue();pump();
    }
  }
  function press() {
    if (frame.classList.contains('off')) return;
    if (mode==='edit') {finishEdit();return;}
    if (busy) return;
    if (mode==='menu') {
      if (menu[index]==='Back') close();
      else if(['HSI','PFD'].includes(menu[index])){
        adi=menu[index]==='PFD';canvas.setAttribute('aria-label',adi?'Attitude':'HSI');close();
      }
      else if (beginEdit(menu[index])) showValue();
    } else if (mode==='normal') {mode='menu';menu=menuItems();index=1;showMenu();}
    else close();
  }
  // Centre the needle: course to the station (VLOC) or to the waypoint (GPS OBS).
  function centre(){
    const item=courseItem(),bearing=item==='Course'&&last.CDI===0?last.nav1Bearing:item==='OBS'?last.gpsBearing:NaN;
    if(!Number.isFinite(bearing) || !beginEdit(item))return false;
    setValue(Math.round(bearing)%360);return true;
  }
  function longPress(){
    if(mode==='edit' && (field==='Course'||field==='OBS'))held=centre();
    else if((mode==='normal' && !adi)||(mode==='menu' && menu[index]==='Heading')){
      if(beginEdit('Heading')){held=true;setValue(Math.round(last.senseHdg)%360);closeWhenSent=true;}
    }
  }
  function angle(e) {
    const b=knob.getBoundingClientRect();
    return Math.atan2(e.clientY-b.y-b.height/2,e.clientX-b.x-b.width/2);
  }
  knob.onpointerdown=e=>{
    if (!e.isPrimary) return;
    knob.setPointerCapture(e.pointerId);
    const b=knob.getBoundingClientRect();
    circular=Math.hypot(e.clientX-b.x-b.width/2,e.clientY-b.y-b.height/2)>10;
    previousAngle=angle(e);start=e.clientY;remainder=0;moved=false;held=false;
    hold=setTimeout(longPress,700);
  };
  let directTurn=false;
  if(!adi){
    let dragX=null,dragRest=0;
    glass.style.touchAction='none';
    glass.onpointerdown=e=>{
      if(!e.isPrimary || adi || !courseItem() || frame.classList.contains('off') || mode==='menu')return;
      glass.setPointerCapture(e.pointerId);dragX=e.clientX;dragRest=0;
    };
    glass.onpointermove=e=>{
      if(dragX===null || !glass.hasPointerCapture(e.pointerId))return;
      dragRest+=(e.clientX-dragX)/8;dragX=e.clientX;  // 8 px of travel per degree
      const steps=Math.trunc(dragRest);
      if(!steps)return;
      dragRest-=steps;
      const item=courseItem();
      if(mode==='edit' && field!==item){finishEdit();return;}
      if(mode!=='edit' && !beginEdit(item))return;
      turn(steps,true);
    };
    glass.onpointerup=glass.onpointercancel=()=>{if(dragX!==null && mode==='edit')finishEdit();dragX=null;};
  }
  knob.onpointermove=e=>{
    if (!knob.hasPointerCapture(e.pointerId) || held) return;
    const a=angle(e), change=a-previousAngle;
    remainder+=circular?Math.atan2(Math.sin(change),Math.cos(change))/.26:(start-e.clientY)/9;
    previousAngle=a;start=e.clientY;
    const steps=Math.trunc(remainder);
    if (steps) {
      if (!moved) directTurn=mode==='normal';
      moved=true;clearTimeout(hold);remainder-=steps;turn(steps);
    }
  };
  knob.onpointerup=e=>{
    clearTimeout(hold);
    if (!knob.hasPointerCapture(e.pointerId)) return;
    if (moved && directTurn && mode==='edit') finishEdit();
    else if (!held && !moved) press();
  };
  knob.onpointercancel=()=>{clearTimeout(hold);if (moved && directTurn && mode==='edit') close();};
  knob.onclick=e=>{if(e.detail===0) press();};
  knob.onkeydown=e=>{
    if (['ArrowUp','ArrowRight','ArrowDown','ArrowLeft'].includes(e.key)) {
      e.preventDefault();const immediate=mode==='normal';turn(['ArrowUp','ArrowRight'].includes(e.key)?1:-1,true);
      if(immediate && mode==='edit') finishEdit();
    }
  };
  power.onpointerdown=e=>{
    if (!e.isPrimary) return;
    power.setPointerCapture(e.pointerId);held=false;
    if (!frame.classList.contains('off')) hold=setTimeout(()=>{
      held=true;frame.classList.add('off');close();
    },5000);
  };
  power.onpointercancel=()=>{clearTimeout(hold);held=true;};
  power.onpointerup=()=>clearTimeout(hold);
  power.onclick=()=>{
    if (held) {held=false;return;}
    if (frame.classList.contains('off')) {frame.classList.remove('off');automatic=true;brightness=100;glass.style.filter='';close();return;}
    if (mode==='light') {automatic=true;brightness=100;glass.style.filter='';}
    clearEdit();mode='light';display.textContent='Backlight  '+(automatic?'Auto':brightness+'%');
  };
  for (const button of [power,knob]) button.oncontextmenu=e=>e.preventDefault();
}
