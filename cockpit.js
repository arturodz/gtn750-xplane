const paired = !!panelPairing.key();
// Controls are disabled without the key; say so where it cannot be missed.
if (!paired) {
  const banner = document.createElement('p');
  banner.id = 'unpaired'; banner.setAttribute('role', 'status');
  banner.textContent = 'Read only · this device is not paired. The bridge was started with --require-key: on the Mac open http://127.0.0.1:8750/pair and open the address it shows on this device.';
  document.body.append(banner);
}
let aircraft, sending = false, selectedRadio;
const dialog = document.getElementById('controls');
const editor = document.getElementById('radioFreq');
let replaceEntry = true;
const formatMHz = (khz, radio) => (khz / 1000).toFixed(radio === 'com1' ? 3 : 2);

const references = {
  bug: {name:'Selected heading',unit:'°',min:0,max:360,step:1},
  altitude: {name:'Selected altitude',unit:'ft',min:-1000,max:99999,step:100},
  vs: {name:'Vertical speed',unit:'ft/min',min:-9999,max:9999,step:100},
  ias: {name:'Indicated airspeed',unit:'kt',min:1,max:999,step:1}
};
function formatReference(key,value){
  const n=Math.round(value);
  return key==='bug'?String(n%360 || 360).padStart(3,'0')+'°':n+' '+references[key].unit;
}
// Knob and wheel turns show at once and are sent as the newest value while turning.
const dialEdits={};
function shownTarget(key){
  const edit=dialEdits[key];
  return edit && performance.now()<edit.until ? edit.value : aircraft[key];
}
function attachDial(control,pick,sync){
  let last,travel,moved=false,key,value,sent,busy=false,timer;
  const show=()=>{dialEdits[key]={value,until:performance.now()+1500};displayCockpit();};
  async function pump(){
    if(busy)return;
    busy=true;
    try{
      while(sent!==value){const v=value;await sendControl(key,v);sent=v;}
      el('feedback').textContent='';
    }catch(e){el('feedback').textContent=e.message;delete dialEdits[key];}
    finally{busy=false;if(dialEdits[key])dialEdits[key].until=performance.now()+900;}
  }
  control.style.touchAction='none';
  control.addEventListener('pointerdown',e=>{
    moved=false;key=null;
    const choice=paired && aircraft && e.isPrimary && pick();
    if(!choice)return;
    key=choice.key;value=sent=Math.round(shownTarget(key));
    control.setPointerCapture(e.pointerId);last=e;travel=0;
    timer=setTimeout(()=>{if(!moved && sync){moved=true;value=sync();show();pump();}},700);
  });
  control.addEventListener('pointermove',e=>{
    if(!key || !control.hasPointerCapture(e.pointerId))return;
    const choice=pick();
    travel+=choice.travel(e.clientX-last.clientX,e.clientY-last.clientY)/choice.pixels;last=e;
    const steps=Math.trunc(travel);
    if(!steps)return;
    travel-=steps;moved=true;clearTimeout(timer);
    const r=references[key];
    value+=steps*r.step;
    value=key==='bug'?((value%360)+360)%360:Math.max(r.min,Math.min(r.max,value));
    show();pump();
  });
  for(const type of ['pointerup','pointercancel'])control.addEventListener(type,()=>clearTimeout(timer));
  // A drag or a long press is an adjustment; only a plain tap opens the keypad.
  control.addEventListener('click',e=>{if(moved){moved=false;e.stopImmediatePropagation();e.preventDefault();}},true);
}
const turnRight=(dx,dy)=>dx-dy;
attachDial(document.querySelector('[data-target="bug"]'),()=>({key:'bug',travel:turnRight,pixels:5}),
  ()=>Math.round(aircraft.senseHdg)%360);
attachDial(document.querySelector('.gmc [data-target="altitude"]'),()=>({key:'altitude',travel:turnRight,pixels:12}),
  ()=>Math.round(aircraft.senseAlt/100)*100);
// The wheel's UP end is toward the bottom of the controller: rolling toward UP raises the nose.
attachDial(document.getElementById('pitchWheel'),()=>aircraft.IAS===2?{key:'ias',travel:(dx,dy)=>-dy,pixels:10}:
  aircraft.VS?{key:'vs',travel:(dx,dy)=>dy,pixels:14}:null);

function displayCockpit() {
  refreshMapFields();refreshActiveRow();
  const mode=aircraft?.xpdrMode;
  el('squawk').querySelector('strong').textContent=Number.isInteger(aircraft?.xpdrCode)?String(aircraft.xpdrCode).padStart(4,'0'):'----';
  el('squawk').querySelector('small').textContent=['OFF','STBY','ON','ALT','TEST','GND','TA','TA/RA'][mode]||'—';
  el('ident').disabled=!paired || sending || ![2,3,5,6,7].includes(mode);
  el('ident').classList.toggle('identActive',!!aircraft?.xpdrIdent);
  for(const b of document.querySelectorAll('[data-xpdr]')){
    b.disabled=!paired || !aircraft || sending;b.setAttribute('aria-pressed',String(Number(b.dataset.xpdr)===mode));
  }
  updateCodeEntry();
  const source=['VLOC','VLOC 2','GPS','GPS 2'][aircraft?.CDI];
  el('cdi').title='CDI · '+(source || '—');
  el('obs').textContent=aircraft?.seq===2?'SUSP':'OBS';
  el('obs').disabled=!paired || sending || aircraft?.CDI!==2 || !aircraft?.gpsFix;
  el('cdi').style.color=source?(aircraft.CDI<2?'#71fa75':'#ff5df0'):'';
  el('cdi').disabled=!paired || sending || !source;
  el('micInd').textContent = ({6:'1',7:'2'})[aircraft?.MIC] ?? '—';
  el('monInd').textContent = [1,2].filter(n=>aircraft?.['listen_com'+n]).join(' ') || '—';
  // X-Plane gps_cdi_sensitivity enumeration.
  const phase=['OCN','ENR','TERM','DPRT','MAPR','APR','RNP','LNAV','LNAV+V','L/VNAV','LP','LPV','LP+V','GLS'][aircraft?.cdiScale]||'';
  const live=document.getElementById('gpsLive');
  live.replaceChildren(...(aircraft?[[aircraft.CDI>=2&&aircraft.gpsFix?phase:'','phase'],[aircraft.seq===2?'SUSP':aircraft.seq===1?'OBS':'','mode'],
    [source||'—',aircraft.CDI<2?'vloc':'gps'],[page==='Map'?'':shownFix(aircraft.gpsFix)||'','fix']]:[]).filter(([t])=>t).map(([t,c])=>{
      const s=document.createElement('span');s.textContent=t;s.className=c;return s;}));
  el('targets').textContent=[
    aircraft?.VS===2?'VS '+formatReference('vs',shownTarget('vs')):'',
    aircraft?.IAS===2?'IAS '+formatReference('ias',shownTarget('ias')):'',
    ['','VNAV armed','VNAV path captured'][aircraft?.VNAV],
    ['','Approach path armed','Approach path captured'][aircraft?.verticalPath]
  ].filter(Boolean).join(' · ');
  for(const b of document.querySelectorAll('[data-target]')){
    const k=b.dataset.target;
    b.querySelector('strong').textContent=aircraft?formatReference(k,shownTarget(k)):'—';
    b.disabled=sending;
  }
  el('goAround').disabled = !paired || !aircraft || sending;
  el('apApply').disabled=!paired || !aircraft || sending;
  for (const b of document.querySelectorAll('[data-mode]')) {
    const v = aircraft?.[b.dataset.mode];
    if(b.dataset.mode==='AP'){
      if(v==null)b.removeAttribute('aria-pressed');
      else b.setAttribute('aria-pressed',String(Boolean(v)));
    }
    b.dataset.status = !v ? '' : (v === 1 && !['AP','FD','YD','TRK'].includes(b.dataset.mode) ? 'Armed' : 'Active');
    b.disabled = !aircraft || !paired || sending;
  }
  for (const w of document.querySelectorAll('.radioWin')) {
    const r = w.dataset.win;
    w.querySelector('strong').textContent = aircraft ? formatMHz(aircraft[r+'_active_khz'],r) : '—';
    w.querySelector('span').textContent = aircraft ? formatMHz(aircraft[r+'_standby_khz'],r) : '—';
    w.querySelector('.activeKey').disabled = !aircraft || !paired || sending;
  }
  for (const b of document.querySelectorAll('[data-audio]')) {
    const key = b.dataset.audio;
    const selected = key.startsWith('mic_') ? aircraft?.MIC === (key === 'mic_com1' ? 6 : 7) : !!aircraft?.[key];
    b.setAttribute('aria-pressed', String(selected));
    b.disabled = !aircraft || !paired || sending;
  }
  syncRadioPage();stripLabels();
  document.getElementById('coupling').textContent = !aircraft ? 'X-Plane offline' :
    paired ? 'X-Plane · onboard navigation source' : 'Read only · pair from the Mac';
}

async function refreshCockpit() {
  try {
    const r = await fetch('/cockpit');
    if (!r.ok) throw Error();
    const prev=aircraft;
    aircraft = await r.json();
    const routeChanged=await updateRoute().catch(()=>false);
    if (routeChanged || (aircraft.airport !== prev?.airport || aircraft.procedure !== prev?.procedure || aircraft.transition !== prev?.transition || aircraft.gpsFix !== prev?.gpsFix || aircraft.seq !== prev?.seq || aircraft.legIndex !== prev?.legIndex)) {
      await readPlan();
      if (page === 'Active Flight Plan' || page === 'Procedures') render();
      drawMap();
    }
  } catch { aircraft = null; }
  displayCockpit();
  if (page === 'DALT / TAS / Winds' && useWindSensors && !document.activeElement.matches('input')) render();
}

async function sendControl(action, value, extra={}) {
  const nav=action==='direct-to'?plan?.nav:data;
  const procedureSelection=['load-approach','activate-approach','direct-to'].includes(action) ?
    {airport:nav.airport,procedure:nav.procedure,transition:action==='direct-to'?plan.transition:selection} : {};
  const r = await fetch('/control', {method:'POST',headers:{'Content-Type':'application/json',
    'X-Panel-Key':panelPairing.key()},body:JSON.stringify({action,value,...procedureSelection,...extra})});
  if (!r.ok) throw Error((r.status === 409 || action==='route' && r.status===400) ? r.statusText : r.status === 400 ? 'Invalid control value.' : 'Check cockpit state before retrying.');
}

async function operate(fn) {
  if (sending) return;
  const msg = document.getElementById('feedback');
  // Say why nothing happened instead of ignoring the touch.
  if (!aircraft || !paired) {
    msg.textContent = !aircraft ? 'X-Plane is offline.' : 'Read only: this device is not paired. Open the pairing link from the Mac (http://127.0.0.1:8750/pair) on this device.';
    return;
  }
  sending = true;
  msg.textContent = ''; displayCockpit();
  try { await fn(); }
  catch (e) { msg.textContent = e.message; }
  finally { await refreshCockpit(); sending = false; displayCockpit(); }
}

function updateCodeEntry(){
  el('xpdrSet').disabled=!paired || !aircraft || sending || !/^[0-7]{4}$/.test(el('xpdrInput').value);
}
el('goAround').onclick = () => operate(() => sendControl('TOGA'));
el('ident').onclick=()=>operate(()=>sendControl('ident'));
let replaceSquawk=true;
el('squawk').onclick=()=>{
  if(page==='Transponder')return;
  const code=aircraft?.xpdrCode;
  el('xpdrInput').value=Number.isInteger(code)?String(code).padStart(4,'0'):'';
  replaceSquawk=true;updateCodeEntry();go('Transponder');
};
for(const digit of '01234567'){
  const b=document.createElement('button');b.textContent=digit;
  b.style.setProperty('--col',Number(digit)%4);b.style.setProperty('--row',Math.floor(Number(digit)/4));
  b.onclick=()=>{
    const field=el('xpdrInput');
    if(replaceSquawk)field.value='';
    replaceSquawk=false;
    if(field.value.length<4)field.value+=digit;
    updateCodeEntry();
  };
  el('xpdrKeys').append(b);
}
el('xpdrErase').onclick=()=>{const f=el('xpdrInput');f.value=f.value.slice(0,-1);replaceSquawk=false;updateCodeEntry();};
el('xpdrVfr').onclick=()=>{el('xpdrInput').value='1200';replaceSquawk=true;updateCodeEntry();};
el('xpdrSet').onclick=()=>operate(async()=>{
  await sendControl('xpdrCode',Number(el('xpdrInput').value));
  if(page==='Transponder')el('back').click();
});
for(const b of document.querySelectorAll('[data-xpdr]'))b.onclick=()=>operate(()=>sendControl('xpdrMode',Number(b.dataset.xpdr)));
el('obs').onclick=()=>operate(()=>sendControl('gps-obs',aircraft.seq));
el('cdi').onclick=()=>operate(()=>sendControl('CDI',aircraft.CDI<2?2:0));

function openControls(section) {
  for (const panel of dialog.querySelectorAll('section')) panel.hidden = panel.id !== section;
  el('closeControls').textContent = section === 'apEditor' ? 'Cancel' : 'Back';
  dialog.showModal();
}

// COM / NAV standby entry as a GTN page: the trainer's round numeric keys (navigation.js keypad), Find, XFER and Enter.
const radioPages={'COM Standby':'com1','NAV Standby':'nav1'};
let radioState={fresh:true,value:''};
// The active half of each window flip-flops active and standby (the unit's XFER); the standby half opens the tuning keypad.
for (const b of document.querySelectorAll('[data-active]')) b.onclick = () => operate(() => sendControl('swap_' + b.dataset.active));
for (const b of document.querySelectorAll('[data-radio]')) b.onclick = () => {
  const radio = b.dataset.radio, next = radio==='com1' ? 'COM Standby' : 'NAV Standby';
  radioState = {fresh:true,value:aircraft ? formatMHz(aircraft[radio+'_standby_khz'],radio) : ''};
  if (radioPages[page]) {page = next; render();} else go(next);
};
function radioValid(v, radio) {
  const khz = Math.round(Number(v)*1000);
  return /^\d{3}(\.\d{1,3})?$/.test(v) && (radio === 'com1' ?
    khz >= 118000 && khz <= 136990 && khz%5 === 0 && khz%25 !== 20 :
    khz >= 108000 && khz <= 117950 && khz%50 === 0);
}
// The first key typed replaces the shown entry; later keys extend it. `s.fresh` records that (it also tells XFER whether the
// entry was touched). Works for the keypad's keys, a keyboard and fill() alike; `clean` shapes the text.
function freshEntry(input, s, clean = v => v) {
  let last = input.value;
  input.addEventListener('input', () => {
    let v = input.value;
    if (s.fresh && v.length > last.length && v.startsWith(last)) v = v.slice(last.length);
    s.fresh = false; input.value = last = clean(v);
    el('screen').classList.remove('found'); el('pageKey').hidden = false;
  });
}
const gtnKey = (cls, label, aria, onclick) => {
  const k = mk('button', cls, label); k.type = 'button'; k.setAttribute('aria-label', aria || label); k.onclick = onclick; return k;
};
function radioPage(screen) {
  const radio = selectedRadio = radioPages[page], com = radio === 'com1', st = radioState, name = com ? 'COM' : 'NAV';
  const input = document.createElement('input');
  input.id = 'radioFreq'; input.value = st.value; input.setAttribute('aria-label', name + ' standby frequency');
  // Digits only: the decimal point is fixed after the third digit, a leading 1 is implied, and Enter completes missing digits.
  const clean = v => {
    let d = v.replace(/\D/g, ''); if (d && d[0] !== '1') d = '1' + d;
    d = d.slice(0, com ? 6 : 5); return d.length > 3 ? d.slice(0, 3) + '.' + d.slice(3) : d;
  };
  const shown = v => {if (st.fresh) return v; const d = v.replace(/\D/g, ''); return d.slice(0, 3).padEnd(3, '_') + '.' + d.slice(3).padEnd(com ? 3 : 2, '_');};
  const tune = xfer => {
    const khz = completeFreq(input.value, com);
    if (!(khz > 0 && radioValid((khz/1000).toFixed(3), radio))) {pad.querySelector('.hint').textContent = 'Enter a valid channel in MHz.'; return;}
    operate(async () => {
      await sendControl(xfer ? (st.fresh ? 'swap_' : 'transfer_') + radio : radio + '_standby_khz', khz);
      if (!(xfer && st.fresh)) rememberFreq(radio, khz);
      if (radioPages[page]) el('back').click();
    });
  };
  const find = gtnKey('radioFind', 'Find', 'Find', () => go('Radio Find')); 
  const monitor = gtnKey('radioMonitor', 'Monitor', 'Monitor', () => {}); monitor.disabled = true; monitor.hidden = !com;
  const xfer = gtnKey('radioXfer', '↕ XFER', 'XFER', () => tune(true)); xfer.id = 'radioXfer';
  keypad(screen, input, {title: name + ' Standby', numeric: true, format: shown, blank: true, ok: () => liveRadio(), enter: () => tune(false),
    extra: mk('div', 'radioExtra', null, find, monitor, xfer)});
  const pad = screen.querySelector('.pad');
  pad.querySelector('.hint').setAttribute('role', 'status');
  freshEntry(input, st, clean);
  input.addEventListener('input', () => {st.value = input.value; pad.querySelector('.hint').textContent = '';});
  syncRadioPage();
}
// A typed entry completes to a channel: 121.5 -> 121.500, 12152 -> 121.525 (25 kHz), NAV 114.3 -> 114.30. NaN while under three digits.
function completeFreq(v, com) {
  const d = v.replace(/\D/g, ''); if (d.length < 3) return NaN;
  let f = d.slice(3);
  if (com) f = f.length === 2 ? f + (/[27]$/.test(f) ? '5' : '0') : f.padEnd(3, '0'); else f = f.padEnd(2, '0');
  return Math.round(Number(d.slice(0, 3) + '.' + f) * 1000);
}
const liveRadio = () => !!aircraft && paired && !sending;
function syncRadioPage() {
  if (!radioPages[page]) return;
  el('pageKey').disabled = !liveRadio(); el('radioXfer').disabled = !liveRadio();
}
// ---- Frequency memory: Recent and User lists live in this browser, per radio.
const freqList = (radio, kind) => {try {return JSON.parse(localStorage.getItem('gtnFreq.' + radio + '.' + kind) || '[]');} catch {return [];}};
const saveFreqList = (radio, kind, list) => {try {localStorage.setItem('gtnFreq.' + radio + '.' + kind, JSON.stringify(list));} catch {}};
const rememberFreq = (radio, khz) => saveFreqList(radio, 'recent', [khz, ...freqList(radio, 'recent').filter(k => k !== khz)].slice(0, 10));
const freqOk = (khz, radio) => radioValid((khz/1000).toFixed(3), radio);
const airportFreqs = id => getProcedure(id).then(d => d.frequencies || []).catch(() => []);
// Frequency rows as the unit draws them: name and "More Information..." beside a key with the frequency.
function freqPairs(container, freqs, onpick, enabled = true) {
  const list = mk('div', 'freqPairs');
  for (const f of freqs) {
    const info = mk('div', 'freqInfo', null, mk('b', '', f.label), mk('small', '', 'More Information...'));
    const val = mk('button', 'freqVal', formatMHz(f.khz, 'com1')); val.type = 'button';
    val.disabled = !enabled || !freqOk(f.khz, 'com1'); val.onclick = () => onpick(f, val);
    list.append(mk('div', 'freqPair', null, info, val));
  }
  if (!freqs.length) list.append(mk('p', '', 'No frequencies listed for this airport.'));
  container.append(list); return list;
}
// Waypoint Info → airport: tapping a frequency loads COM1 standby through the normal control.
function setComStandby(f, btn) {
  operate(async () => {
    await sendControl('com1_standby_khz', f.khz); rememberFreq('com1', f.khz);
    const old = btn.textContent; btn.textContent = 'Standby ✓'; setTimeout(() => {if (btn.isConnected) btn.textContent = old;}, 1800);
  });
}
// Find: Recent / Nearest / Flight Plan / User, for COM (airports) and NAV (navaids).
const findTabNames = ['Recent', 'Nearest', 'Flight Plan', 'User'];
let findTab = 'Recent', freqAirport;
function radioFind(screen) {
  const radio = selectedRadio, com = radio === 'com1', name = com ? 'COM' : 'NAV', pos = positionFix;
  screen.className = 'findPage'; el('title').hidden = true;
  const list = mk('div', 'dtoList comList'), tabs = mk('div', 'findTabs');
  const kindWord = {Recent: 'Recent', Nearest: 'Nearest ' + (com ? 'Airport' : 'VOR'), 'Flight Plan': 'Flight Plan ' + (com ? 'Airport' : 'Navaid'), User: 'User'};
  for (const t of findTabNames) {
    const b = mk('button', '', t); b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(t === findTab));
    b.onclick = () => {findTab = t; render();}; tabs.append(b);
  }
  const panel = mk('section', 'comFind', null, mk('h2', '', 'Find ' + kindWord[findTab] + ' ' + name + ' Frequencies'), tabs, list);
  panel.setAttribute('aria-label', 'Find ' + name + ' Frequencies'); screen.append(panel);
  const pick = khz => {radioState = {fresh:false, value:formatMHz(khz, radio)}; el('back').click();};
  const none = text => list.append(mk('p', 'findNone', text));
  const freqKey = (khz, extra) => {
    const b = mk('button', 'freqOnly', formatMHz(khz, radio)); b.type = 'button'; b.disabled = !freqOk(khz, radio); b.onclick = () => pick(khz);
    return extra ? mk('div', 'freqUser', null, b, extra) : b;
  };
  // Airport or navaid row: identifier and name, distance and bearing, then the key that picks (or opens) its frequencies.
  const row = (r, press, label) => {
    const [t, dist] = pos ? bearingDistance(pos, r) : ['', ''];
    const arrow = mk('i', 'dtoArrow', '↑'); if (pos) arrow.style.transform = 'rotate(' + (parseFloat(t) - pos.heading) + 'deg)';
    const key = mk('button', '', label); key.type = 'button'; press(key);
    list.append(mk('div', 'findRow', null, mk('div', 'who', null, mk('b', '', r.id), mk('small', '', r.name || ''), com ? mk('i', 'aptGlyph') : ''),
      mk('div', 'where', null, mk('span', '', dist), pos ? mk('span', '', null, arrow, mk('b', '', ' ' + magnetic(parseFloat(t)))) : ''), key));
    return key;
  };
  const airportRow = r => {
    const key = row(r, k => {k.disabled = true;}, '…');
    airportFreqs(r.id).then(fs => {
      if (!key.isConnected) return;
      const ok = fs.filter(f => freqOk(f.khz, 'com1'));
      if (!fs.length) key.textContent = 'None';
      else if (fs.length === 1) {key.textContent = formatMHz(fs[0].khz, 'com1'); key.disabled = !ok.length; key.onclick = () => pick(fs[0].khz);}
      else {key.innerHTML = 'Multiple<br>FREQ'; key.disabled = false; key.onclick = () => {freqAirport = {id:r.id, name:r.name}; go('Radio Airport');};}
    });
  };
  const navaidRow = r => row(r, k => {if (Number.isFinite(r.freq) && freqOk(r.freq, 'nav1')) k.onclick = () => pick(r.freq); else k.disabled = true;},
    Number.isFinite(r.freq) ? formatMHz(r.freq, 'nav1') : '—');
  const show = r => com ? airportRow(r) : navaidRow(r);
  if (findTab === 'Recent') {
    for (const k of freqList(radio, 'recent')) list.append(freqKey(k));
    if (!list.children.length) none('None');
  } else if (findTab === 'User') {
    const add = mk('button', 'freqAdd', 'Add entry'); add.type = 'button';
    const refreshAdd = () => {
      const khz = completeFreq(radioState.value, com);
      add.textContent = radioState.value && freqOk(khz, radio) ? 'Add ' + radioState.value : 'Add entry';
      add.disabled = !(radioState.value && freqOk(khz, radio) && !freqList(radio, 'user').includes(khz));
    };
    for (const k of freqList(radio, 'user')) {
      const rm = mk('button', 'freqRemove', '✕'); rm.type = 'button'; rm.setAttribute('aria-label', 'Remove ' + formatMHz(k, radio));
      rm.onclick = () => {saveFreqList(radio, 'user', freqList(radio, 'user').filter(x => x !== k)); render();};
      list.append(freqKey(k, rm));
    }
    refreshAdd(); add.onclick = () => {saveFreqList(radio, 'user', [...freqList(radio, 'user'), completeFreq(radioState.value, com)]); render();};
    if (!list.children.length) none('None'); list.append(add);
  } else if (findTab === 'Nearest') {
    if (!pos) none('Waiting for aircraft position');
    else navGet('/points', {q:'', nearest:'1', kind:com ? 1 : 3, lat:pos.lat, lon:pos.lon}).then(rows => {
      if (!list.isConnected) return;
      for (const r of rows.slice(0, 10)) show(r);
      if (!rows.length) none('None within 200 NM');
    }).catch(() => {if (list.isConnected) none('Navigation database unavailable');});
  } else {
    const f = flightRoute, legs = f?.legs || [], ids = [];
    const add = id => {if (id && !ids.includes(id)) ids.push(id);};
    if (com) {add(f?.fields?.ADEP); legs.filter(l => l.kind === 1).forEach(l => add(l.id)); add(f?.fields?.ADES);}
    else legs.filter(l => l.kind === 3).forEach(l => add(l.id));
    if (!ids.length) none('Flight plan is empty');
    Promise.all(ids.map(id => com ?
      getProcedure(id).then(d => ({id, name:d.name, lat:d.datum_lat, lon:d.datum_lon})).catch(() => ({id})) :
      navGet('/points', {q:id, nearest:'0', kind:3, lat:pos?.lat ?? 0, lon:pos?.lon ?? 0}).then(fs => fs.find(r => r.id === id) || {id}).catch(() => ({id}))
    )).then(rows => {if (list.isConnected) rows.forEach(r => (Number.isFinite(r.lat) ? show(r) : show({...r, lat:0, lon:0})));});
  }
}
// Airport Frequencies: the unit's pop-up over the Find page; picking a frequency fills the standby entry.
function radioAirport(screen) {
  screen.className = 'findPage'; el('title').hidden = true;
  if (selectedRadio) {radioFind(screen); screen.querySelector('.comFind').inert = true; screen.append(mk('div', 'findDim'));}  // the Find page stays visible, dimmed, behind the pop-up
  screen.className = 'findPage';
  const a = freqAirport || {id:'', name:''}, list = mk('div', 'dtoList');
  const panel = mk('section', 'airFreq', null, mk('h2', '', 'Airport Frequencies'),
    mk('div', 'airId', null, mk('small', '', 'Airport:'), mk('b', '', a.id)), list);
  panel.setAttribute('aria-label', 'Airport Frequencies'); screen.append(panel);
  airportFreqs(a.id).then(fs => {
    if (!list.isConnected) return;
    freqPairs(list, fs, f => {radioState = {fresh:false, value:formatMHz(f.khz, 'com1')}; historyStack.pop(); el('back').click();});
  });
}
// ---- Top strip: station ident and type under NAV, facility name for COM, from what is already loaded.
const stationType = new Map();
let warmAt = 0;
function warmFacilities() {
  if (!positionFix || Date.now() - warmAt < 120000) return;
  warmAt = Date.now();
  navGet('/points', {q:'', nearest:'1', kind:1, lat:positionFix.lat, lon:positionFix.lon}).then(rows => rows.slice(0, 6).forEach(r => airportFreqs(r.id))).catch(() => {});
  for (const id of [flightRoute?.fields?.ADEP, flightRoute?.fields?.ADES]) if (id) airportFreqs(id);
}
const facilityKind = label => {
  const t = String(label).toUpperCase().split(/\s+/).pop();
  return ({TOWER:'TWR', GROUND:'GND', APPROACH:'APP', DEPARTURE:'DEP', CLEARANCE:'CLR', ATIS:'ATIS'})[t] || t;
};
// The nearest airport that lists this frequency, and only within 50 NM of the aircraft: a remembered airport that shares it is not "here".
function facilityFor(khz) {
  const pos = positionFix; if (!pos) return '';
  let best = '', bestNm = 50;
  for (const d of new Set([data, ...catalog.values()])) {
    const f = d?.frequencies?.find(f => f.khz === khz);
    if (!f || !Number.isFinite(d.datum_lat) || !Number.isFinite(d.datum_lon)) continue;
    const nm = parseFloat(bearingDistance(pos, {lat:d.datum_lat, lon:d.datum_lon})[1]);
    if (nm < bestNm) {bestNm = nm; best = d.airport + ' ' + facilityKind(f.label);}
  }
  return best;
}
function stripLabels() {
  warmFacilities();
  const nav = aircraft?.nav1Id || aircraft?.nav1DmeId || '';
  if (nav && !stationType.has(nav)) {
    stationType.set(nav, '');
    const pos = positionFix;
    navGet('/points', {q:nav, nearest:'0', kind:3, lat:pos?.lat ?? 0, lon:pos?.lon ?? 0})
      .then(rows => stationType.set(nav, rows.some(r => r.id === nav && (!pos || parseFloat(bearingDistance(pos, r)[1]) <= 200)) ? 'VOR' : '')).catch(() => stationType.delete(nav));
  }
  const text = {com1: aircraft ? facilityFor(aircraft.com1_active_khz) : '', nav1: nav};
  const kind = {nav1: nav && stationType.get(nav) ? nav + ' ' + stationType.get(nav) : ''};
  for (const b of document.querySelectorAll('[data-active]')) {
    const r = b.dataset.active;
    for (const [cls, value] of [['ident', text[r]], ['kind', kind[r]]]) {
      let n = b.querySelector('.' + cls);
      if (!n) {n = document.createElement('em'); n.className = cls; b.append(n);}
      if (n.textContent !== (value || '')) n.textContent = value || '';
    }
  }
}
// Audio Panel and Intercom are GTN pages now; Audio's keys keep their data-audio hooks so displayCockpit() lights them.
const openPage = name => {
  if (page === name) return;
  if (page === 'Audio Panel' || page === 'Intercom Setup') {page = name; render();} else go(name);
};
document.getElementById('audioBtn').onclick = () => openPage('Audio Panel');
function audioPage(screen) {
  screen.className = 'audioPage'; el('title').hidden = true;
  const key = (label, audio, cls = '') => {
    const b = mk('button', cls, label); b.type = 'button';
    if (audio) {b.dataset.audio = audio; b.onclick = () => operate(() => sendControl(audio, aircraft[audio] ? 0 : 1));} else b.disabled = true;
    return b;
  };
  const left = mk('div', 'audioLeft', null, mk('h2', '', 'Audio Panel'), key('Split Mode'), key('Playback Controls'), key('Cabin Speaker'), key('Speaker Volume'), key('3D Audio'));
  const mon = mk('div', 'audioCol', null, mk('small', '', 'Monitored Radios'),
    ...[['COM1', 'listen_com1'], ['COM2', 'listen_com2'], ['NAV1', 'listen_nav1'], ['NAV2', 'listen_nav2']].map(([l, a]) => key(l, a)));
  const mic = mk('div', 'audioCol', null, mk('small', '', 'MIC Selection'), key('COM1 MIC', 'mic_com1'), key('COM2 MIC', 'mic_com2'), key('Passenger Address'));
  for (const b of [...mon.querySelectorAll('button'), ...mic.querySelectorAll('button')]) b.setAttribute('aria-label', b.textContent);
  screen.append(left, mk('div', 'audioRight', null, mon, mic));
  displayCockpit();
}
const seats=['Pilot','Co-Pilot','Passenger'];
const intercom=seats.map(()=>({volume:80,auto:true,squelch:25}));
let seat=0, seatOpen=false, audioContext;
function showSeat() {
  if(!el('icsVol'))return;
  const ch=intercom[seat];
  el('icsVol').value=ch.volume; el('icsSq').value=ch.squelch; el('icsSq').disabled=ch.auto;
  el('icsAuto').setAttribute('aria-pressed',String(ch.auto));
  el('icsVolText').textContent=ch.volume+'%';el('icsSqText').textContent=ch.auto?'Auto':ch.squelch+'%';
  el('icsTitle').textContent=seats[seat]+' Audio Setup';
  [...el('seats').children].forEach((b,i)=>b.setAttribute('aria-pressed',String(seatOpen&&seat===i)));
  el('screen').classList.toggle('icsOpen',seatOpen);
  el('icsVolDown').disabled=ch.volume<=0;el('icsVolUp').disabled=ch.volume>=100;
  el('icsSqDown').disabled=ch.auto||ch.squelch<=0;el('icsSqUp').disabled=ch.auto||ch.squelch>=100;
  el('icsLevel').value=ch.volume+'% volume · '+(ch.auto?'automatic squelch':ch.squelch+'% squelch');
}
el('icsBtn').onclick=()=>openPage('Intercom Setup');
// Intercom Setup: three seat keys joined by the trainer's arrows; a seat opens its Volume / Squelch pop-up over the dimmed page.
function intercomPage(screen){
  screen.className='icsPage';el('title').hidden=true;seatOpen=false;
  const slider=(id,label)=>{const i=mk('input');i.type='range';i.min=0;i.max=100;i.id=id;i.setAttribute('aria-label',label);return i;};
  const seatsBox=mk('div','',null);seatsBox.id='seats';
  for(const [i,name] of seats.entries()){
    const b=mk('button','seat'+i,name+' VOL/SQ');b.type='button';b.onclick=()=>{seat=i;seatOpen=true;showSeat();};seatsBox.append(b);
  }
  const arrowKey=(id,label,dir,onclick)=>{const b=mk('button','icsStep '+dir);b.id=id;b.type='button';b.setAttribute('aria-label',label);b.onclick=onclick;return b;};
  const step=(key,d)=>()=>{const ch=intercom[seat];ch[key]=Math.max(0,Math.min(100,ch[key]+d));showSeat();};
  const auto=mk('button','',null,'Auto Squelch');auto.id='icsAuto';auto.type='button';
  auto.onclick=()=>{intercom[seat].auto=!intercom[seat].auto;showSeat();};
  const check=mk('button','','Test signal');check.id='icsCheck';check.type='button';
  const level=mk('output');level.id='icsLevel';
  const vol=slider('icsVol','Volume'),sq=slider('icsSq','Squelch');
  const volText=mk('b');volText.id='icsVolText';const sqText=mk('b');sqText.id='icsSqText';
  const title=mk('h3');title.id='icsTitle';
  const panel=mk('section','icsBox',null,title,
    mk('div','icsRow',null,mk('span','','Volume'),arrowKey('icsVolDown','Volume down','l',step('volume',-10)),mk('div','wedge',null,volText,vol),arrowKey('icsVolUp','Volume up','r',step('volume',10))),
    mk('div','icsRow',null,auto,arrowKey('icsSqDown','Squelch down','l',step('squelch',-10)),mk('div','wedge',null,sqText,sq),arrowKey('icsSqUp','Squelch up','r',step('squelch',10))),
    mk('div','icsTest',null,check,level));
  const arrows=['h','l','r'].map(k=>{const a=mk('i','icsArrow '+k);a.setAttribute('aria-hidden','true');return a;});
  screen.append(mk('h2','','Intercom Setup'),...arrows,seatsBox,mk('div','icsDim'),panel);
  vol.oninput=e=>{intercom[seat].volume=Number(e.target.value);showSeat();};
  sq.oninput=e=>{intercom[seat].squelch=Number(e.target.value);showSeat();};
  check.onclick=async()=>{
    const ch=intercom[seat];
    if(!ch.auto && ch.squelch>=60){el('icsLevel').value='Test signal below squelch threshold';return;}
    audioContext ??= new AudioContext(); await audioContext.resume();
    const osc=audioContext.createOscillator(),gain=audioContext.createGain(),t=audioContext.currentTime;
    osc.frequency.value=550;gain.gain.setValueAtTime(0,t);gain.gain.linearRampToValueAtTime(ch.volume/100*0.12,t+.02);
    gain.gain.linearRampToValueAtTime(0,t+.35);osc.connect(gain).connect(audioContext.destination);osc.start(t);osc.stop(t+.36);
  };
  showSeat();
}
for (const b of document.querySelectorAll('[data-mode]')) b.onclick = () =>
  operate(() => sendControl(b.dataset.mode));
document.getElementById('closeControls').onclick = () => dialog.close();
(async function pollCockpit() {
  if (!sending) await refreshCockpit();
  setTimeout(pollCockpit,document.hidden?1500:400);
})();

el('pitchWheel').onclick=()=>openControls('pitchMenu');
let editTarget, initialNumberSelected;
const apValue=el('apValue');
for(const button of document.querySelectorAll('[data-target]')){
  button.onclick=()=>{
    editTarget=button.dataset.target;
    const ref=references[editTarget];
    el('apName').textContent=ref.name;
    apValue.setAttribute('aria-label',ref.name);
    apValue.value=aircraft?String(Math.round(aircraft[editTarget]) || 0):'';
    if(editTarget==='bug' && apValue.value==='0')apValue.value='360';
    el('apUnits').textContent=ref.unit;
    el('apDown').textContent='−'+ref.step;el('apUp').textContent='+'+ref.step;
    el('apSign').disabled=ref.min>=0;
    el('apError').textContent=!paired?'Pair the iPad to set this value.':!aircraft?'X-Plane offline':'';
    openControls('apEditor');apValue.focus();apValue.select();initialNumberSelected=true;
  };
}
apValue.addEventListener('pointerdown',()=>{initialNumberSelected=false;});
apValue.addEventListener('keydown',()=>{initialNumberSelected=false;});
for(const key of ['1','2','3','4','5','6','7','8','9','±','0','⌫']){
  const button=document.createElement('button');button.textContent=key;
  if(key==='±')button.id='apSign';
  if(key==='⌫'){button.setAttribute('aria-label','Backspace');button.className='apBack';}
  button.onpointerdown=e=>e.preventDefault();
  button.onclick=()=>{
    if(key==='±'){apValue.value=apValue.value.startsWith('-')?apValue.value.slice(1):'-'+apValue.value;}
    else{
      let start=apValue.selectionStart,end=apValue.selectionEnd;
      if(key==='⌫' && initialNumberSelected)start=end=apValue.value.length;
      if(key==='⌫' && start===end)start=Math.max(0,start-1);
      if(key!=='⌫' && apValue.value.length-(end-start)>=apValue.maxLength)return;
      apValue.setRangeText(key==='⌫'?'':key,start,end,'end');
    }
    initialNumberSelected=false;apValue.focus();el('apError').textContent='';
  };
  el('apKeys').append(button);
}
for(const [button,direction] of [[el('apDown'),-1],[el('apUp'),1]]){
  button.onclick=()=>{
    const r=references[editTarget];
    let n=Number(apValue.value)+direction*r.step;
    if(!Number.isFinite(n))return;
    if(editTarget==='bug')n=((n%360)+360)%360 || 360;
    apValue.value=String(Math.max(r.min,Math.min(r.max,n)));el('apError').textContent='';
  };
}
el('apApply').onclick=()=>{
  const r=references[editTarget],n=Number(apValue.value);
  if(!/^-?\d+$/.test(apValue.value) || n<r.min || n>r.max){
    el('apError').textContent='Enter '+r.min+' to '+r.max+' '+r.unit+'.';return;
  }
  operate(async()=>{
    try{await sendControl(editTarget,n);dialog.close();}
    catch(e){el('apError').textContent=e.message;}
  });
};
apValue.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();el('apApply').click();}};
const engineFields=[
  ['enginePower', [
    ['map','MAP','inHg',1], ['rpm','RPM','',0], ['power','Power','%',0]
  ]],
  ['engineSystems', [
    ['oilT','Oil temp','°F',0], ['oilP','Oil press','psi',0],
    ['bus','Bus','V',1], ['amps','Battery','A',1], ['oat','OAT','°C',0]
  ]],
  ['engineFuel', [
    ['flow','Fuel flow','gph',1], ['used','Fuel used','gal',1],
    ['remaining','Remaining','gal',1], ['minutes','Endurance','h:mm',0]
  ]]
];
// EDM-style gauges (landscape layout): arc dials for MAP and RPM, horizontal bars for oil and fuel flow.
// Arc scales adapt to the redline: MAP covers redlines above 40 (turbo), RPM stays a round number above the redline.
const ARCS={map:{lo:10,step:10,minor:2,unit:'In Hg'},rpm:{lo:500,step:500,minor:100}};
function arcScale(key,band){
  const red=band?.redHigh,{lo,step,minor,unit}=ARCS[key];
  const hi=key==='map'?(red>40?Math.ceil((red+1)/5)*5:40):Math.max(3000,Math.ceil((red+100)/500)*500||0);
  return {lo,hi,step,minor,unit};
}
const BARS={oilP:{lo:0,hi:120},oilT:{lo:100,hi:250},flow:{lo:0,hi:20}};
const svgNode=(name,attrs={},text)=>{
  const node=document.createElementNS('http://www.w3.org/2000/svg',name);
  for(const [key,value] of Object.entries(attrs))node.setAttribute(key,value);
  if(text!==undefined)node.textContent=text;
  return node;
};
const ARC_C=[100,100];
const arcPoint=(radius,fraction)=>{const angle=Math.PI*(1-fraction);return [ARC_C[0]+radius*Math.cos(angle),ARC_C[1]-radius*Math.sin(angle)];};
const arcPath=(radius,from,to)=>{const [x0,y0]=arcPoint(radius,from),[x1,y1]=arcPoint(radius,to);return 'M'+x0.toFixed(2)+' '+y0.toFixed(2)+'A'+radius+' '+radius+' 0 0 1 '+x1.toFixed(2)+' '+y1.toFixed(2);};
const arcLine=(r0,r1,f,attrs)=>{const [x0,y0]=arcPoint(r0,f),[x1,y1]=arcPoint(r1,f);return svgNode('path',{d:'M'+x0.toFixed(1)+' '+y0.toFixed(1)+'L'+x1.toFixed(1)+' '+y1.toFixed(1),...attrs});};
// JPI-style dial: thick band (radius 60, 10 thick), white ticks and numerals outside it, a white triangle on the outer edge.
function arcGauge(key){
  const svg=svgNode('svg',{viewBox:'-8 0 216 112','aria-hidden':'true',class:'arc'});
  svg.append(svgNode('path',{d:arcPath(60,0,1),class:'arcTrack'}),svgNode('g',{class:'arcZones'}),svgNode('g',{class:'arcScale'}),
    svgNode('path',{d:'M0 -55L-4.5 -46H4.5Z',class:'arcPointer',transform:'translate(100 100)'}));
  svg.append(svgNode('text',{x:204,y:110,class:'arcUnit'},ARCS[key].unit||''));
  return svg;
}
const clampFraction=(value,lo,hi)=>Math.max(0,Math.min(1,(value-lo)/(hi-lo)));
// Normal range green, yellow/red beyond the model limits; no limits means no colour.
function zoneStops(band,lo,hi){
  if(!band)return [];
  const f=v=>Number.isFinite(v)?clampFraction(v,lo,hi):null,
    redLow=f(band.redLow),yellowLow=f(band.yellowLow),yellowHigh=f(band.yellowHigh),redHigh=f(band.redHigh);
  if(Number.isFinite(band.greenLow)){
    const points=[lo,hi,...Object.values(band)].filter(v=>Number.isFinite(v)&&v>=lo&&v<=hi);
    const ticks=[...new Set(points)].sort((a,b)=>a-b);
    return ticks.slice(1).map((end,i)=>{
      const start=ticks[i],v=(start+end)/2;
      const color=v<band.redLow||v>band.redHigh?'#ff6865':v>band.yellowHigh?'#ffcc45':
        v>=band.whiteLow&&v<=band.whiteHigh?'#fff':v>=band.greenLow&&v<=band.greenHigh?'#53d65d':'#41464a';
      return [color,f(start),f(end)];
    });
  }
  const greenFrom=yellowLow??redLow??0,greenTo=yellowHigh??redHigh??1,stops=[];
  if(redLow!==null)stops.push(['#ff6865',0,redLow]);
  if(yellowLow!==null)stops.push(['#ffcc45',redLow??0,yellowLow]);
  stops.push(['#53d65d',greenFrom,greenTo]);
  if(yellowHigh!==null)stops.push(['#ffcc45',yellowHigh,redHigh??1]);
  if(redHigh!==null)stops.push(['#ff6865',redHigh,1]);
  return stops.filter(([,from,to])=>to>from);
}
function barGauge(key){
  const {lo,hi}=BARS[key],gauge=document.createElement('div');
  gauge.className='hgauge';gauge.setAttribute('aria-hidden','true');
  gauge.innerHTML='<i class="zones"></i><i class="ptr"></i><span class="lo">'+lo+'</span><span class="hi">'+hi+'</span>';
  return gauge;
}
function drawArc(key,data){
  const svg=document.querySelector('[data-field="'+key+'"] svg'),n=data?.[key],band=engineLimits[key];
  const {lo,hi,step,minor}=arcScale(key,band),stops=zoneStops(band,lo,hi).filter(([color])=>color!=='#ff6865'),signature=JSON.stringify([lo,hi,stops,band?.redHigh,band?.redLow]);
  const zones=svg.querySelector('.arcZones'),scale=svg.querySelector('.arcScale');
  if(zones.dataset.sig!==signature){
    zones.dataset.sig=signature;zones.replaceChildren();scale.replaceChildren();
    for(const [color,from,to] of stops)zones.append(svgNode('path',{d:arcPath(60,from,to),stroke:color,class:'arcBand'}));
    const reds=[band?.redHigh,band?.redLow].filter(Number.isFinite).map(v=>clampFraction(v,lo,hi));
    for(const f of reds)zones.append(arcLine(53,68,f,{class:'arcRedline'}));
    const frac=v=>(v-lo)/(hi-lo);
    for(let v=lo;v<=hi+1e-6;v+=minor)scale.append(arcLine(66,v%step?68:71,frac(v),{class:v%step?'arcMinor':'arcMajor'}));
    for(let v=key==='map'?lo:lo+step;v<hi-1e-6;v+=step){
      if(Number.isFinite(band?.redHigh)&&Math.abs(frac(v)-frac(band.redHigh))<.05)continue;
      const f=frac(v),[x,y]=arcPoint(92,f);
      scale.append(svgNode('text',{x:x.toFixed(1),y:(y+4.5).toFixed(1),class:'arcTick'},v));
    }
    const label=(v,f,close)=>{const [x,y]=arcPoint(close?104:92,f);scale.append(svgNode('text',{x:x.toFixed(1),y:(y+4.5).toFixed(1),class:'arcRedNum'},Number(v.toFixed(1))));};
    if(Number.isFinite(band?.redHigh)){
      const f=clampFraction(band.redHigh,lo,hi),near=[...scale.querySelectorAll('.arcTick')].some(t=>Math.abs(frac(+t.textContent)-f)<.11);
      label(band.redHigh,f,near);
    }
  }
  const pointer=svg.querySelector('.arcPointer');
  if(Number.isFinite(n)){
    pointer.setAttribute('transform','translate(100 100) rotate('+(180*clampFraction(n,lo,hi)-90).toFixed(1)+')');
    pointer.style.display='';
  }else pointer.style.display='none';
}
function drawGauges(data){
  for(const key of Object.keys(ARCS))drawArc(key,data);
  for(const [key,range] of Object.entries(BARS)){
    const lo=range.lo,hi=Math.max(range.hi,Math.ceil((engineLimits[key]?.redHigh||0)/5)*5);
    const gauge=document.querySelector('[data-field="'+key+'"] .hgauge'),n=data?.[key];
    const stops=zoneStops(engineLimits[key],lo,hi);
    gauge.querySelector('.hi').textContent=hi;
    gauge.firstChild.style.background=stops.length?'linear-gradient(to right,'+stops.map(([color,from,to])=>color+' '+100*from+'%,'+color+' '+100*to+'%').join(',')+')':'';
    const pointer=gauge.querySelector('.ptr');
    pointer.style.display=Number.isFinite(n)?'':'none';
    if(Number.isFinite(n))pointer.style.left=100*clampFraction(n,lo,hi)+'%';
  }
}
for(const [id,fields] of engineFields){
  for(const [key,label,unit] of fields){
    const group=document.createElement('div'), term=document.createElement('dt'), reading=document.createElement('dd');
    const value=document.createElement('strong'), units=document.createElement('small');
    term.textContent=label;
    value.dataset.engine=key;value.textContent='—';units.textContent=unit;
    reading.append(value,units);group.append(term,reading);group.dataset.field=key;
    if(ARCS[key])group.prepend(arcGauge(key));
    if(BARS[key])group.append(barGauge(key));
    el(id).append(group);
  }
}
let engineLimits={};
function engineAlert(value,band){
  if(!band || !Number.isFinite(value))return '';
  if(value<=band.redLow || value>=band.redHigh)return 'red';
  if(value<band.yellowLow || value>band.yellowHigh)return 'yellow';
  return '';
}
function applyEngineAlert(node,value,band){
  const severity=engineAlert(value,band);
  node.dataset.alert=severity;
  if(severity)node.setAttribute('aria-label',node.textContent+' '+severity+' limit');
  else node.removeAttribute('aria-label');
}
function limitTable(){
  const rows=el('engineLimitRows'),missing=[];
  rows.replaceChildren();
  for(const [key,label,unit] of [...engineFields.flatMap(([,fields])=>fields),['egt','EGT','°F'],['cht','CHT','°F'],['tit','TIT','°F']]){
    const band=engineLimits[key];
    if(!band){missing.push(label);continue;}
    const row=rows.insertRow();
    row.insertCell().textContent=[label,unit].filter(Boolean).join(' · ');
    for(const color of ['green','white']){
      const lo=band[color+'Low'],hi=band[color+'High'];
      row.insertCell().textContent=Number.isFinite(lo)&&Number.isFinite(hi)?lo+'–'+hi:'—';
    }
    for(const color of ['yellow','red']){
      const thresholds=[],low=band[color+'Low'],high=band[color+'High'];
      if(Number.isFinite(low))thresholds.push((color==='red'?'≤ ':'< ')+Number(low.toFixed(2)));
      if(Number.isFinite(high))thresholds.push((color==='red'?'≥ ':'> ')+Number(high.toFixed(2)));
      row.insertCell().textContent=thresholds.join(' / ')||'—';
    }
  }
  el('engineNoLimits').textContent=missing.length?'No model limit: '+missing.join(', '):'';
}
el('showEngineLimits').onclick=()=>{limitTable();el('engineLimits').showModal();};
function renderEngine(data){
  engineLimits=data?.limits||{};
  if(el('engineLimits').open)limitTable();
  for(const [,fields] of engineFields) for(const [key,,,digits] of fields){
    const n=data?.[key];
    let text='—';
    if(Number.isFinite(n)){
      const mins=Math.floor(n);
      text=key==='minutes'?Math.floor(mins/60)+':'+String(mins%60).padStart(2,'0'):(Math.abs(n)<0.5*10**-digits?0:n).toFixed(digits);
    }
    const value=document.querySelector('[data-engine="'+key+'"]');
    value.textContent=text;applyEngineAlert(value,n,engineLimits[key]);
    // Oil readings inside their limits read green at a glance.
    if(['oilT','oilP'].includes(key) && engineLimits[key] && Number.isFinite(n) && !value.dataset.alert && (!Number.isFinite(engineLimits[key].greenLow)||(n>=engineLimits[key].greenLow && n<=engineLimits[key].greenHigh)))value.dataset.alert='green';
  }
  drawGauges(data);
  const [head,egt,cht]=el('cylinders').rows;
  const count=Math.max(data?.egt?.length||0,data?.cht?.length||0);
  for(const [row,values] of [[head,null],[egt,data?.egt],[cht,data?.cht]]){
    const cells=Math.max(1,count);
    while(row.cells.length>cells+1)row.deleteCell(-1);
    for(let i=0;i<cells;i++){
      let cell=row.cells[i+1];
      if(!cell){
        cell=document.createElement(row===head?'th':'td');
        if(row===head)cell.scope='col';
        row.append(cell);
      }
      if(row===head){
        cell.textContent=count?i+1:'—';
      }else{
        const temperature=values?.[i];
        cell.textContent=Number.isFinite(temperature)?Math.round(temperature):'—';
        applyEngineAlert(cell,temperature,engineLimits[row===egt?'egt':'cht']);
        cell.style.setProperty('--level',scaleLevel(temperature,row===egt?EGT_SCALE:CHT_SCALE)+'%');
      }
    }
  }
  renderChart(data?.egt||[],data?.cht||[],count,data?.tit||[]);
}
// Fixed analyzer scales (°F) keep bars comparable from one sample to the next. Values off the scale pin to its ends.
const EGT_SCALE=[1000,1700],CHT_SCALE=[100,500],TIT_SCALE=[1000,1750];
const scaleLevel=(value,[low,high])=>Number.isFinite(value)?Math.max(1.5,Math.min(100,100*(value-low)/(high-low))):0;
function chartColumn(i){
  const column=document.createElement('div');
  column.className='cyl';column.style.setProperty('--c',i+2);
  column.innerHTML='<b class="val egt"></b><div class="bars"><span class="track egt"><i></i></span><span class="track cht"><i></i></span></div><b class="val cht"></b><em>'+(i+1)+'</em>';
  return column;
}
let chartSelected=null,chartSample=[[],[],0,[]];
el('engineChart').addEventListener('click',event=>{
  const column=event.target.closest('.cyl');
  if(!column)return;
  const index=[...el('engineChart').getElementsByClassName('cyl')].indexOf(column);
  chartSelected=chartSelected===index?null:index;
  renderChart(...chartSample);
});
function renderChart(egt,cht,count,tit=[]){
  chartSample=[egt,cht,count,tit];
  const chart=el('engineChart'),columns=chart.getElementsByClassName('cyl'),n=count?Math.min(count,12):4;
  while(columns.length>n)columns[columns.length-1].remove();
  while(columns.length<n)chart.append(chartColumn(columns.length));
  chart.style.setProperty('--n',n);
  chart.dataset.dense=n>8?'1':'';chart.dataset.empty=count?'':'1';
  for(const [kind,scale] of [['egt',EGT_SCALE],['cht',CHT_SCALE]]){
    const band=engineLimits[kind]||{};
    for(const [name,key] of [['rl','redHigh'],['yl','yellowHigh']])
      chart.style.setProperty('--'+kind+'-'+name,Number.isFinite(band[key])?100*(band[key]-scale[0])/(scale[1]-scale[0])+'%':'-50%');
  }
  const hottest=values=>{
    const known=values.filter(Number.isFinite);
    return known.length>1?values.indexOf(Math.max(...known)):-1;
  };
  const hot={egt:hottest(egt),cht:hottest(cht)},spread=egt.filter(Number.isFinite);
  el('egtDif').textContent='DIF '+(spread.length>1?Math.round(Math.max(...spread)-Math.min(...spread)):'—');
  const selected=chartSelected!==null&&chartSelected<n?chartSelected:Math.max(0,hot.cht);
  for(const [kind,values] of [['egt',egt],['cht',cht]])
    el('sel'+kind).textContent=Number.isFinite(values[selected])?Math.round(values[selected]):'—';
  renderTit(chart,tit,n);
  const chtBand=engineLimits.cht||{};
  el('chtLimit').textContent=Number.isFinite(chtBand.redHigh)?Math.round(chtBand.redHigh):'';
  for(let i=0;i<n;i++)columns[i].lastElementChild.toggleAttribute('data-sel',i===selected);
  for(let i=0;i<n;i++)for(const [kind,values,scale] of [['egt',egt,EGT_SCALE],['cht',cht,CHT_SCALE]]){
    const temperature=values[i],value=columns[i].querySelector('.val.'+kind),track=columns[i].querySelector('.track.'+kind);
    value.textContent=Number.isFinite(temperature)?Math.round(temperature):'—';
    applyEngineAlert(value,temperature,engineLimits[kind]);
    value.toggleAttribute('data-hot',hot[kind]===i);
    track.dataset.alert=value.dataset.alert;track.toggleAttribute('data-hot',hot[kind]===i);
    track.style.setProperty('--level',scaleLevel(temperature,scale)+'%');
  }
}
// Turbo engines only: a white TIT bar (one per turbo) to the right of the last cylinder, own 1000-1750 scale, red limit line.
function renderTit(chart,tit,n){
  const values=tit.filter(Number.isFinite).slice(0,2),band=engineLimits.tit||{};
  for(const old of chart.querySelectorAll('.tit'))old.remove();
  chart.dataset.tit=values.length?'1':'';
  if(!values.length)return;
  const [low,high]=TIT_SCALE,pct=v=>100*(v-low)/(high-low)+'%',column=n+2;
  chart.style.setProperty('--tit-rl',Number.isFinite(band.redHigh)?pct(band.redHigh):'-50%');
  const add=(tag,cls,row,html)=>{const node=document.createElement(tag);node.className='tit '+cls;node.style.gridColumn=column;node.style.gridRow=row;node.innerHTML=html;chart.append(node);return node;};
  const text=values.length>1?['L','R']:['',''];
  values.forEach((v,i)=>{
    const node=add('b','val',i+2,(text[i]?'<small>'+text[i]+'</small>':'')+Math.round(v));
    applyEngineAlert(node,v,band);
  });
  if(values.length===1)add('small','lbl',3,'TIT');
  const bars=add('div','bars',4,'');
  values.forEach(v=>{
    const track=document.createElement('span');track.className='track tit';
    track.innerHTML='<i></i>';track.style.setProperty('--level',scaleLevel(v,TIT_SCALE)+'%');
    applyEngineAlert(track,v,band);bars.append(track);
  });
  bars.insertAdjacentHTML('beforeend','<s class="hi">'+high+'</s><s class="lo">'+low+'</s>'+(Number.isFinite(band.redHigh)?'<u>'+Math.round(band.redHigh)+'</u>':''));
  add('em','',5,'T');
}
(async function pollEngine(){
  if(!document.hidden){
    try{
      const response=await fetch('/engine',{cache:'no-store',signal:AbortSignal.timeout(3000)});
      if(!response.ok)throw Error();
      renderEngine(await response.json());
    }catch{renderEngine(null);}
  }
  setTimeout(pollEngine,1500);
})();

// Title icon: pick the sprite cell from the title text (the unit draws a small icon before it).
{
  const t = el('title'), icons = {'Home':0, 'Active Flight Plan':1, 'Procedures':2, 'Procedures – Approach':3, 'PROC – Approach':3, 'PROC – Departure':4, 'PROC – Arrival':5, 'Nearest':6, 'Utilities':8, 'System':9};
  const mark = () => {const i = icons[t.textContent]; if (i == null) {delete t.dataset.ti; t.style.removeProperty('--ti');} else {t.dataset.ti = i; t.style.setProperty('--ti', i);}};
  new MutationObserver(mark).observe(t, {childList:true, characterData:true, subtree:true}); mark();
}
