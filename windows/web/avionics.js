// Radio stack: audio panel, two COM/NAV radios, transponder, DME and ADF, live from X-Plane.
'use strict';
const $ = (sel, root=document) => root.querySelector(sel);
const html = (el, markup) => { el.innerHTML = markup; return el; };

// ---- frequency rules (all values in kHz, as /avionics-state reports them)
const BANDS = {
  com: {low:118000, high:136990, big:1000, small:25, digits:6, format:v=>(v/1000).toFixed(3),
        valid:v=>v>=118000 && v<=136990 && v%5===0 && v%25!==20, fromDigits:d=>Number(d.padEnd(6,'0'))},
  nav: {low:108000, high:117950, big:1000, small:50, digits:5, format:v=>(v/1000).toFixed(2),
        valid:v=>v>=108000 && v<=117950 && v%50===0, fromDigits:d=>Number(d.padEnd(5,'0'))*10},
  adf: {low:100, high:1799, big:10, small:1, digits:4, format:v=>String(v),
        valid:v=>v>=100 && v<=1799, fromDigits:d=>Number(d)},
};
function step(band, value, big, dir) {
  const b = BANDS[band];
  if (band === 'adf') {
    const span = b.high-b.low+1;
    return b.low + ((value-b.low + dir*(big ? b.big : b.small)) % span + span) % span;
  }
  // MHz and kHz roll over separately, like a real radio.
  let mhz = Math.floor(value/1000), khz = value%1000;
  if (big) {
    const lo = b.low/1000, hi = Math.floor(b.high/1000), span = hi-lo+1;
    mhz = lo + ((mhz-lo+dir) % span + span) % span;
  } else {
    khz = Math.round(khz/b.small)*b.small;
    khz = ((khz + dir*b.small) % 1000 + 1000) % 1000;
  }
  return mhz*1000+khz;
}

// ---- state, polling and writes
let state = null, updated = 0, lastWrite = 0, readOnly = false;
const pend = {};   // stateKey -> {value, until}: shown at once while the aircraft catches up
const show = key => {
  const p = pend[key];
  if (p && state && (state[key] === p.value || performance.now() > p.until)) delete pend[key];
  return pend[key] ? pend[key].value : state?.[key];
};
const has = key => state && Number.isFinite(state[key]);
const status = $('output'), connection = $('#connection'), toast = $('#toast');
let toastTimer;
function say(text) {
  toast.textContent = text; toast.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => toast.hidden = true, 3500);
}
function markReadOnly() {
  readOnly = true; connection.classList.add('hint');
  say('Read only: this device may not change the radios.');
}
async function post(action, value) {
  const key = panelPairing.key();
  if (!key) { markReadOnly(); return false; }
  const response = await fetch('/control', {method:'POST', headers:{'Content-Type':'application/json','X-Panel-Key':key},
    body:JSON.stringify({action, value}), signal:AbortSignal.timeout(4000)});
  if (response.status === 403) { markReadOnly(); return false; }
  if (!response.ok) throw Error(response.status);
  lastWrite = performance.now();
  return true;
}
// Values: the newest one wins while a request is in flight (fast knob turns collapse).
const queues = {};
function set(action, value, stateKey) {
  if (stateKey) pend[stateKey] = {value, until:performance.now()+3000};
  const q = queues[action] || (queues[action] = {});
  q.value = value; q.dirty = true;
  render();
  if (!q.busy) pump(action);
}
async function pump(action) {
  const q = queues[action]; q.busy = true;
  try {
    while (q.dirty) { q.dirty = false; if (!await post(action, q.value)) break; }
  } catch { say('X-Plane did not accept that change.'); }
  finally { q.busy = false; }
}
// Commands (swap, ident, mic): every press counts.
async function press(action, optimistic) {
  if (optimistic) { for (const [k, v] of Object.entries(optimistic)) pend[k] = {value:v, until:performance.now()+3000}; render(); }
  try { await post(action, null); } catch { say('X-Plane did not accept that.'); }
}

async function poll() {
  if (!document.hidden) {
    try {
      const requested = performance.now();
      const r = await fetch('/avionics-state', {headers:{'X-Panel-Key':panelPairing.key()||''}, cache:'no-store', signal:AbortSignal.timeout(1800)});
      if (!r.ok) throw Error();
      const s = await r.json();
      if (requested >= lastWrite) {
        state = s; updated = performance.now();
        if (s.paired && !readOnly) connection.classList.remove('hint');
        connection.textContent = (s.paired && !readOnly ? 'Controls enabled · ' : 'Read only · ') + 'X-Plane';
      }
    } catch {}
    render();
  }
  setTimeout(poll, document.hidden || !state ? 400 : 250);
}

// ---- building blocks
// Tapping a knob opens the keypad: small tap-and-hold zones were too fiddly on a touch screen.
// A mouse wheel over the knob still steps the standby (shift: MHz / 10 kHz).
function knob(label, onTap, onTurn) {
  const el = document.createElement('button');
  el.type = 'button'; el.className = 'knob';
  el.setAttribute('aria-label', label+' frequency keypad');
  el.innerHTML = '<span class="knobPad" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></span>';
  el.addEventListener('click', onTap);
  el.addEventListener('wheel', e => { e.preventDefault(); onTurn(e.shiftKey, e.deltaY < 0 ? 1 : -1); }, {passive:false});
  return el;
}
function key(text, aria, onClick, extra='') {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'key '+extra; b.innerHTML = text;
  if (aria) b.setAttribute('aria-label', aria);
  b.addEventListener('click', onClick);
  return b;
}
const fmt = (band, value) => Number.isFinite(value) ? BANDS[band].format(value) : '---.--';

// ---- keypad for typing a frequency
// Digits fill the frequency from the left: COM 1 2 1 5 → 121.500, NAV 1 1 3 9 → 113.90, ADF 3 5 0 → 350.
const pad = $('#pad'), padValue = $('#padValue'), padSet = $('#padSet'), padActive = $('#padActive'), padHint = $('#padHint'), padNow = $('#padNow');
let padBand, padDigits = '', padDone;
const padValueOf = () => padDigits.length >= 3 ? BANDS[padBand].fromDigits(padDigits) : NaN;
// Could these digits still grow into a valid frequency? Lets the keypad warn as soon as a wrong digit is typed.
function padPossible(band, digits) {
  const b = BANDS[band];
  if (band === 'adf') {
    for (let v = b.low; v <= b.high; v++) if (String(v).startsWith(digits)) return true;
    return false;
  }
  const lo = String(b.low).slice(0, digits.length), hi = String(b.high).slice(0, digits.length);
  return digits.length > 3 || (digits >= lo && digits <= hi);
}
function padShow() {
  const b = BANDS[padBand], v = padValueOf(), ok = b.valid(v);
  let text = padDigits.padEnd(b.digits, '_');
  if (padBand !== 'adf') text = text.slice(0, 3)+'.'+text.slice(3);
  else text = padDigits || '___';
  padValue.textContent = text + (padBand === 'adf' ? ' kHz' : ' MHz');
  padSet.disabled = padActive.disabled = !ok;
  const range = `${b.format(b.low)}–${b.format(b.high)}`;
  padHint.textContent = padDigits && !padPossible(padBand, padDigits) || padDigits.length >= 3 && !ok && padDigits.length === b.digits
    ? `Not a ${padBand.toUpperCase()} frequency (${range}${padBand === 'com' ? ', 25 or 8.33 kHz' : padBand === 'nav' ? ', 50 kHz' : ''})`
    : padDigits.length >= 3 && !ok ? 'Keep typing…' : `Range ${range}`;
  padHint.classList.toggle('bad', /^Not/.test(padHint.textContent));
}
function openPad(title, band, now, done) {
  padBand = band; padDigits = ''; padDone = done;
  $('#padTitle').textContent = title;
  padNow.textContent = Number.isFinite(now) ? 'Standby now '+BANDS[band].format(now) : '';
  padShow(); pad.showModal();
}
function padType(k) {
  if (k === '⌫') padDigits = padDigits.slice(0, -1);
  else if (k === 'C') padDigits = '';
  else if (padDigits.length < BANDS[padBand].digits) padDigits += k;
  padShow();
}
for (const k of ['1','2','3','4','5','6','7','8','9','C','0','⌫']) {
  const b = document.createElement('button'); b.type = 'button'; b.textContent = k;
  b.setAttribute('aria-label', k === '⌫' ? 'Delete digit' : k === 'C' ? 'Clear' : k);
  b.onclick = () => padType(k);
  $('#padKeys').append(b);
}
const padFinish = active => { if (padSet.disabled) return; const v = padValueOf(); pad.close(); padDone(v, active); };
$('#padCancel').onclick = () => pad.close();
padSet.onclick = () => padFinish(false);
padActive.onclick = () => padFinish(true);
pad.addEventListener('click', e => { if (e.target === pad) pad.close(); });   // tap outside the keypad
pad.addEventListener('keydown', e => {
  if (/^[0-9]$/.test(e.key)) padType(e.key);
  else if (e.key === 'Backspace') padType('⌫');
  else if (e.key === 'Delete') padType('C');
  else if (e.key === 'Enter') padFinish(e.shiftKey);
  else return;
  e.preventDefault();
});
// Set the standby, or (for "Set ACTIVE") set it and swap it in with one transfer request, which the
// plugin runs under its control lock so another tablet cannot change the standby in between.
async function tune(action, value, sk, active, swap, ak) {
  if (!active) return set(action, value, sk);
  const old = show(ak), until = performance.now()+3000;
  pend[ak] = {value, until}; if (Number.isFinite(old)) pend[sk] = {value:old, until};
  render();
  try { await post('transfer_'+swap.replace('swap_', ''), value); } catch { say('X-Plane did not accept that change.'); }
}

// ---- audio panel
const audio = $('#audio');
html(audio, '<div class="tag">AUDIO</div>');
const audioKeys = {};
const listen = [['com1','COM 1'],['com2','COM 2'],['nav1','NAV 1'],['nav2','NAV 2'],['adf1','ADF'],['dme','DME'],['mkr','MKR']];
const mics = [['com1','COM 1 MIC',6],['com2','COM 2 MIC',7]];
// Row 1: microphone selectors and marker audio; row 2: receivers to listen to.
for (const [radio, label, value] of mics) {
  const b = key('<span class="led"></span>'+label, 'Transmit on '+label.replace(' MIC',''), () => press('mic_'+radio, {mic:value}), 'mic');
  audioKeys['mic_'+radio] = b; audio.append(b);
}
const markers = document.createElement('div'); markers.className = 'markers';
markers.innerHTML = '<div class="lamp o" title="Outer marker">O</div><div class="lamp m" title="Middle marker">M</div><div class="lamp i" title="Inner marker">I</div>';
for (const [radio, label] of listen) {
  const stateKey = 'listen_'+radio;
  const b = key('<span class="led"></span>'+label, 'Listen to '+label, () => set(stateKey, show(stateKey) ? 0 : 1, stateKey));
  audioKeys[stateKey] = b;
}
// Order: [COM1 MIC][COM2 MIC][COM1][COM2][NAV1][NAV2]... arranged so both rows are full.
audio.append(audioKeys.listen_mkr, audioKeys.listen_dme, audioKeys.listen_adf1, markers);
for (const k of ['listen_com1','listen_com2','listen_nav1','listen_nav2']) audio.append(audioKeys[k]);
for (const k of ['listen_com1','listen_com2','listen_nav1','listen_nav2']) audioKeys[k].classList.add('wide');

// ---- COM/NAV radios
const radios = [1, 2].map(n => {
  const el = $('#radio'+n);
  html(el, `<div class="tag">COM ${n}</div><div class="tag right">NAV ${n}</div>
    <div class="window">
      <div class="cell"><span class="digits" data-k="com${n}Active"></span><span class="small dim">ACTIVE</span></div>
      <div class="cell"><button class="stby digits" data-k="com${n}Standby" aria-label="COM ${n} standby, tap to type"></button><span class="small dim">STBY</span></div>
      <div class="divider"></div>
      <div class="cell"><span class="digits" data-k="nav${n}Active"></span><span class="small dim" data-id="nav${n}">ACTIVE</span></div>
      <div class="cell"><button class="stby digits" data-k="nav${n}Standby" aria-label="NAV ${n} standby, tap to type"></button><span class="small dim">STBY</span></div>
    </div>
    <div class="controls" data-side="com"></div><div class="controls" data-side="nav"></div>`);
  for (const band of ['com', 'nav']) {
    const radio = band+n, side = el.querySelector(`[data-side="${band}"]`);
    const action = radio+'_standby_khz', sk = radio+'Standby', ak = radio+'Active';
    const turn = (big, dir) => { if (has(sk)) set(action, step(band, show(sk), big, dir), sk); };
    const type = () => has(sk) && openPad(`${band.toUpperCase()} ${n}`, band, show(sk), (v, active) => tune(action, v, sk, active, 'swap_'+radio, ak));
    const flip = key('⇄', `Swap ${band.toUpperCase()} ${n} active and standby`, () => press('swap_'+radio, {[ak]:show(sk), [sk]:show(ak)}), 'flip');
    side.append(flip, document.createElement('span'), knob(`${band.toUpperCase()} ${n}`, type, turn));
    el.querySelector(`[data-k="${sk}"]`).onclick = type;
  }
  return el;
});

// ---- transponder
const xpdr = $('#xpdr');
const MODES = ['OFF', 'SBY', 'ON', 'ALT'];
// X-Plane's other modes, for transponders that have them. TA and TA/RA report altitude too, so they light ALT.
const MODE_NAMES = [...MODES, 'TEST', 'GND', 'TA', 'TA/RA'];
html(xpdr, `<div class="tag">TRANSPONDER</div>
  <div class="modes"></div>
  <div class="window"><span class="small" data-x="mode"></span><span class="digits code" data-x="code"></span>
    <span class="small" data-x="alt" style="text-align:right"></span></div>
  <div class="side"></div><div class="pad"></div>`);
let entry = '', entryTimer;
// SBY, ON and ALT carry a green lamp like the audio keys; OFF keeps a hidden one so the labels line up.
const modeKeys = MODES.map((m, i) => key((i ? '<span class="led"></span>' : '<span class="led" style="visibility:hidden"></span>')+m, 'Transponder '+m, () => set('xpdrMode', i, 'xpdrMode')));
xpdr.querySelector('.modes').append(modeKeys[1], modeKeys[2], modeKeys[0], modeKeys[3]);
xpdr.querySelector('.side').append(
  key('IDENT', 'Ident', () => press('ident', {xpdrIdent:1})),
  key('VFR', 'Set VFR code 1200', () => { entry = ''; set('xpdrCode', 1200, 'xpdrCode'); }));
for (const d of '01234567') xpdr.querySelector('.pad').append(key(d, 'Digit '+d, () => {
  clearTimeout(entryTimer);
  entry += d;
  if (entry.length === 4) { set('xpdrCode', Number(entry), 'xpdrCode'); entry = ''; }
  else entryTimer = setTimeout(() => { entry = ''; render(); }, 8000);
  render();
}));
xpdr.querySelector('.pad').append(key('CLR', 'Delete digit', () => { entry = entry.slice(0, -1); render(); }));

// Green lamp on keys that select a state (lit while aria-pressed); a hidden one keeps neighbouring labels level.
const LED = '<span class="led"></span>', NO_LED = '<span class="led" style="visibility:hidden"></span>';

// ---- DME (a stand-alone indicator slaved to NAV 1 or NAV 2)
const prefs = (() => { try { return JSON.parse(localStorage.getItem('avionicsPrefs')) || {}; } catch { return {}; } })();
const savePrefs = () => { try { localStorage.setItem('avionicsPrefs', JSON.stringify(prefs)); } catch {} };
prefs.dmeSource ??= 1; prefs.dmeView ??= 'gst';
const dme = $('#dme');
html(dme, `<div class="tag">DME</div><div></div>
  <div class="window">
    <div class="field"><span class="digits" data-d="nm"></span><span class="small dim">NM</span></div>
    <div class="field"><span class="digits" data-d="b"></span><span class="small dim" data-d="bl"></span></div>
    <div class="field"><span class="digits" data-d="c"></span><span class="small dim" data-d="cl"></span></div>
  </div>
  <div class="switches"><div class="seg" data-seg="src"></div><div class="seg" data-seg="view"></div></div>`);
const dmeKeys = {
  1: key(LED+'N1', 'DME from NAV 1', () => { prefs.dmeSource = 1; savePrefs(); render(); }),
  2: key(LED+'N2', 'DME from NAV 2', () => { prefs.dmeSource = 2; savePrefs(); render(); }),
  freq: key(LED+'FREQ', 'Show distance and frequency', () => { prefs.dmeView = 'freq'; savePrefs(); render(); }),
  gst: key(LED+'GS/T', 'Show distance, ground speed and time', () => { prefs.dmeView = 'gst'; savePrefs(); render(); }),
};
dme.querySelector('[data-seg="src"]').append(dmeKeys[1], dmeKeys[2]);
dme.querySelector('[data-seg="view"]').append(dmeKeys.freq, dmeKeys.gst);

// ---- ADF
const adf = $('#adf');
const ADF_MODES = ['', 'ANT', 'ADF', 'BFO'];
let adfView = 'frq', flightStart = Date.now(), etStart = Date.now();
html(adf, `<div class="tag">ADF</div>
  <div class="window"><span class="small" data-a="mode"></span><span class="digits" data-a="active"></span>
    <span class="small dim" data-a="label"></span><button class="stby digits" data-a="right" aria-label="ADF standby, tap to type"></button></div>
  <div class="keys"></div>`);
const adfKeys = {
  power: key(LED+'ON/OFF', 'ADF power', () => set('adfMode', show('adfMode') ? 0 : 2, 'adfMode')),
  adf: key(LED+'ADF', 'ADF or antenna mode', () => set('adfMode', show('adfMode') === 2 ? 1 : 2, 'adfMode')),
  bfo: key(LED+'BFO', 'Beat frequency oscillator', () => set('adfMode', show('adfMode') === 3 ? 2 : 3, 'adfMode')),
  frq: key(NO_LED+'FRQ ⇄', 'Swap ADF active and standby', () => {
    if (adfView !== 'frq') { adfView = 'frq'; render(); return; }
    press('swap_adf1', {adfActive:show('adfStandby'), adfStandby:show('adfActive')});
  }),
  flt: key(NO_LED+'FLT/ET', 'Show flight or elapsed time', () => {
    adfView = adfView === 'flt' ? 'et' : 'flt'; render();
    post('adf_timer_view', null).catch(() => {});  // the aircraft's own ADF display, where it has one
  }),
  rst: key(NO_LED+'SET/RST', 'Restart elapsed timer', () => {
    etStart = Date.now(); adfView = 'et'; render();
    if (has('etSec')) press('adf_timer_reset', {etSec:0});
  }),
};
adf.querySelector('.keys').append(...Object.values(adfKeys));
const adfTune = (big, dir) => {
  adfView = 'frq';
  if (has('adfStandby')) set('adf1_standby_khz', step('adf', show('adfStandby'), big, dir), 'adfStandby');
};
const adfType = () => {
  adfView = 'frq'; render();
  has('adfStandby') && openPad('ADF', 'adf', show('adfStandby'), (v, active) => tune('adf1_standby_khz', v, 'adfStandby', active, 'swap_adf1', 'adfActive'));
};
adf.append(knob('ADF', adfType, adfTune));
adf.querySelector('[data-a="right"]').onclick = () => {
  if (adfView !== 'frq') { adfView = 'frq'; render(); return; }
  adfType();
};
const clock = ms => { const s = Math.floor(ms/1000); return Math.floor(s/60)%100+':'+String(s%60).padStart(2,'0'); };

// ---- drawing
// A frequency with its decimals a little smaller, like a real radio: 119<small>.100</small>.
function freq(el, value, missing) {
  const [whole, dec] = String(value).split('.');
  const markup = dec === undefined ? whole : whole+'<span class="dec">.'+dec+'</span>';
  if (el.dataset.f !== markup) { el.innerHTML = markup; el.dataset.f = markup; }
  el.classList.toggle('missing', !!missing);
}
function text(el, value, missing) {
  el.textContent = value; delete el.dataset.f;
  el.classList.toggle('missing', !!missing);
}
function render() {
  const live = state && performance.now()-updated < 2500;
  status.hidden = live;
  if (!live) status.textContent = state ? 'No data from X-Plane' : 'Connecting to X-Plane…';
  if (!state) return;
  for (const [k, b] of Object.entries(audioKeys)) {
    const on = k.startsWith('mic_') ? show('mic') === (k === 'mic_com1' ? 6 : 7) : !!show(k);
    b.setAttribute('aria-pressed', on);
    b.disabled = !k.startsWith('mic_') && !has(k);
  }
  markers.children[0].classList.toggle('on', !!state.outerMarker);
  markers.children[1].classList.toggle('on', !!state.middleMarker);
  markers.children[2].classList.toggle('on', !!state.innerMarker);
  for (const el of radios) for (const span of el.querySelectorAll('[data-k]')) {
    const k = span.dataset.k, band = k.slice(0, 3), v = show(k);
    freq(span, fmt(band, v), !Number.isFinite(v));
    span.classList.toggle('pending', k in pend);
  }
  for (const n of [1, 2]) {
    const id = state['nav'+n+'Id'];
    $(`[data-id="nav${n}"]`).textContent = id ? id : 'ACTIVE';
  }
  // Transponder
  const mode = show('xpdrMode'), code = show('xpdrCode');
  xpdr.classList.toggle('off', mode === 0);
  const altitude = mode === 3 || mode === 6 || mode === 7;
  modeKeys.forEach((b, i) => b.setAttribute('aria-pressed', i === 3 ? altitude : mode === i));
  $('[data-x="mode"]', xpdr).textContent = state.xpdrIdent ? 'IDENT' : MODE_NAMES[mode] ?? '';
  $('[data-x="mode"]', xpdr).classList.toggle('ident', !!state.xpdrIdent);
  text($('[data-x="code"]', xpdr), entry ? entry.padEnd(4, '_') : Number.isFinite(code) ? String(code).padStart(4, '0') : '----');
  const alt = state.pressureAlt;
  $('[data-x="alt"]', xpdr).innerHTML = altitude && Number.isFinite(alt)
    ? `PRESS ALT<br>FL ${alt <= -50 ? '-' : ''}${String(Math.abs(Math.round(alt/100))).padStart(3, '0')}` : mode === 1 ? 'STANDBY' : '';
  // DME
  const src = 'nav'+prefs.dmeSource, ok = !!state[src+'HasDme'];
  for (const k of [1, 2]) dmeKeys[k].setAttribute('aria-pressed', prefs.dmeSource === k);
  dmeKeys.freq.setAttribute('aria-pressed', prefs.dmeView === 'freq');
  dmeKeys.gst.setAttribute('aria-pressed', prefs.dmeView === 'gst');
  const nm = state[src+'DmeNm'], kt = state[src+'DmeKt'], min = state[src+'DmeMin'];
  text($('[data-d="nm"]', dme), ok && Number.isFinite(nm) ? (nm < 100 ? nm.toFixed(1) : Math.round(nm)) : '--.-', !ok);
  if (prefs.dmeView === 'freq') {
    text($('[data-d="b"]', dme), 'N'+prefs.dmeSource, false); $('[data-d="bl"]', dme).textContent = 'SOURCE';
    freq($('[data-d="c"]', dme), fmt('nav', show(src+'Active')), false); $('[data-d="cl"]', dme).textContent = 'MHz';
  } else {
    text($('[data-d="b"]', dme), ok && Number.isFinite(kt) ? Math.round(kt) : '---', !ok); $('[data-d="bl"]', dme).textContent = 'KT';
    text($('[data-d="c"]', dme), ok && min > 0 && Number.isFinite(min) ? Math.min(99, Math.round(min)) : '--', !ok || !(min > 0)); $('[data-d="cl"]', dme).textContent = 'MIN';
  }
  // ADF
  const am = show('adfMode');
  adf.classList.toggle('off', am === 0);
  adfKeys.adf.setAttribute('aria-pressed', am === 2 || am === 3);
  adfKeys.bfo.setAttribute('aria-pressed', am === 3);
  adfKeys.power.setAttribute('aria-pressed', !!am);
  $('[data-a="mode"]', adf).textContent = ADF_MODES[am] ?? '';
  text($('[data-a="active"]', adf), fmt('adf', show('adfActive')), !has('adfActive'));
  const right = $('[data-a="right"]', adf), label = $('[data-a="label"]', adf);
  if (adfView === 'frq') { label.textContent = 'FRQ'; text(right, fmt('adf', show('adfStandby')), !has('adfStandby')); }
  else {
    // X-Plane's flight time and timer, so the panel and the cockpit ADF agree; the page's own clocks without them.
    const key = adfView === 'flt' ? 'fltSec' : 'etSec';
    label.textContent = adfView.toUpperCase();
    text(right, clock(has(key) ? show(key)*1000 : Date.now()-(adfView === 'flt' ? flightStart : etStart)));
  }
  right.classList.toggle('pending', 'adfStandby' in pend && adfView === 'frq');
}

connection.onclick = () => {
  $('#helpStatus').textContent = !state ? 'Waiting for data from X-Plane.'
    : state.paired && !readOnly ? 'Controls are enabled. Source: X-Plane.'
    : 'Read only. Set require_key=0 in the plugin settings.txt, or pair this device, to change the radios.';
  $('#help').showModal();
};
setInterval(() => { if (state && adfView !== 'frq') render(); }, 1000);
setInterval(render, 1000);
poll();
