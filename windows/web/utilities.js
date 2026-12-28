// Utilities › Flight Timers and Utilities › Fuel Planning, laid out like the GTN 750 pages.
// Flight Timers: a generic timer counting up or down (the device's clock), and the flight timer and departure time,
// which start at power-on (the X-Plane flight was loaded) or when the aircraft leaves the ground, as chosen.
// Fuel Planning: from present position to the active waypoint or the destination of the X-Plane flight plan, with
// fuel on board, fuel flow and ground speed from X-Plane (Use Sensor Data) or typed in.
'use strict';

// ------------------------------------------------------------------------------------------------- Flight Timers
const timerStore = (() => {
  const load = (key, fallback) => { try { return {...fallback, ...JSON.parse(localStorage.getItem(key))}; } catch { return {...fallback}; } };
  const save = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} };
  // Generic timer: `since` (device ms) while running, `elapsed` (s) banked from earlier runs, `from` (s) the count-down start.
  const generic = load('gtnGenericTimer', {mode:'up', running:false, since:0, elapsed:0, from:0, expired:false});
  // Flight timer and departure time. The plugin follows lift-offs and landings (`airSec`, `departUtc`), so they are right
  // whichever page was open; this keeps the choices and what Reset set for the flight `flightId`. `departAfter`: the
  // lift-offs so far when the departure time was reset on the ground, to take the next one.
  const cleared = {reset:0, airReset:0, departUtc:null, departAfter:null};
  const flight = load('gtnFlightTimer', {criteria:'In Air', departCriteria:'In Air', flightId:null, ...cleared});
  return {generic, flight, cleared, saveGeneric: () => save('gtnGenericTimer', generic), saveFlight: () => save('gtnFlightTimer', flight)};
})();

// H:MM:SS, as the unit shows its timers (hours not padded).
function hms(seconds) {
  if (!Number.isFinite(seconds)) return '__:__:__';
  const s = Math.max(0, Math.floor(seconds));
  return Math.floor(s/3600) + ':' + String(Math.floor(s/60)%60).padStart(2, '0') + ':' + String(s%60).padStart(2, '0');
}
// Seconds the generic timer has run, and what it shows: counting down it shows what is left, then counts up from zero.
function genericReading(now = Date.now()) {
  const g = timerStore.generic, run = g.elapsed + (g.running ? (now - g.since)/1000 : 0);
  if (g.mode === 'down' && run < g.from) return {seconds: g.from - run, down: true};
  return {seconds: g.mode === 'down' ? run - g.from : run, down: false};
}
// Called with every /cockpit reading: a newly loaded flight starts afresh, and a reset departure time takes the next lift-off.
function flightTimersTick(a) {
  const f = timerStore.flight;
  if (!Number.isFinite(a?.flightTime)) return;
  if (f.flightId !== a.flightId) { Object.assign(f, timerStore.cleared, {flightId:a.flightId}); timerStore.saveFlight(); }
  if (f.departAfter != null && a.liftoffs > f.departAfter) { Object.assign(f, {departUtc:a.liftUtc, departAfter:null}); timerStore.saveFlight(); }
  if (timerStore.generic.mode === 'down' && timerStore.generic.running && !timerStore.generic.expired && !genericReading().down) {
    timerStore.generic.expired = true; timerStore.saveGeneric(); utilityToast('Timer expired.');
  }
}
function flightTimerSeconds(a) {
  const f = timerStore.flight, t = a?.flightTime;
  if (!Number.isFinite(t)) return NaN;
  if (f.criteria === 'Power On') return t - f.reset;
  return Math.max(0, a.airSec - f.airReset);
}
function departureUtc(a) {
  const f = timerStore.flight;
  if (f.departCriteria === 'Power On') return Number.isFinite(a?.utc) && Number.isFinite(a?.flightTime) ? a.utc - a.flightTime : NaN;
  return f.departAfter != null ? NaN : f.departUtc ?? a?.departUtc ?? NaN;
}
const utcClock = s => Number.isFinite(s) ? String(Math.floor(((s%86400)+86400)%86400/3600)).padStart(2, '0') + ':' +
  String(Math.floor(((s%3600)+3600)%3600/60)).padStart(2, '0') + 'Z' : '__:__';
function utilityToast(text) {
  const m = el('feedback'); m.textContent = text;
  clearTimeout(utilityToast.timer); utilityToast.timer = setTimeout(() => { if (m.textContent === text) m.textContent = ''; }, 4000);
}

// A key in the unit's form: caption above, value in cyan below.
function utilKey(caption, value, onclick, cls = '') {
  const b = mk('button', 'utilKey ' + cls, null, mk('small', '', caption), mk('span', '', value));
  b.type = 'button'; b.onclick = onclick; b.setAttribute('aria-label', caption); return b;
}
// A read-only result: caption over value and unit.
function utilResult(caption, cls) {
  const c = mk('div', 'utilRes ' + cls), v = mk('b'), u = mk('i');
  c.append(mk('small', '', caption), v, u); return {c, v, u};
}

function flightTimersPage(screen, grid) {
  el('title').textContent = 'Utilities – Flight Timers';
  grid.classList.add('timersGrid');
  const g = timerStore.generic, f = timerStore.flight;
  const section = (title, ...kids) => mk('section', 'timerSection', null, mk('h2', '', title), ...kids);
  // Generic timer: the value key sets the count-down start; Start/Stop, Reset and Up/Down beside it.
  const value = utilKey('Generic Timer', '', () => {
    numberEntry = {title:'Count Down From (H:MM:SS)', max:5, format:v => {const q = v.padStart(5, '0'); return q[0] + ':' + q.slice(1, 3) + ':' + q.slice(3);},
      ok:v => /^\d{1,5}$/.test(v) && +v.padStart(5, '0').slice(1, 3) < 60 && +v.padStart(5, '0').slice(3) < 60 && +v > 0,
      apply:v => {const q = v.padStart(5, '0'); Object.assign(g, {mode:'down', from:+q[0]*3600 + +q.slice(1, 3)*60 + +q.slice(3), elapsed:0, running:false, expired:false}); timerStore.saveGeneric();}};
    go('Number Entry');
  }, 'timerValue');
  const start = utilKey('Timer', '', () => {
    if (g.running) {g.elapsed += (Date.now() - g.since)/1000; g.running = false;} else {g.since = Date.now(); g.running = true;}
    timerStore.saveGeneric(); update();
  }, 'timerStart');
  const reset = utilKey('Timer', 'Reset', () => {Object.assign(g, {running:false, elapsed:0, expired:false}); timerStore.saveGeneric(); update();}, 'timerReset');
  reset.setAttribute('aria-label', 'Reset generic timer');
  const mode = utilKey('Count', '', () => {
    const run = genericReading();
    // Switching keeps the shown time running in the other direction, as on the unit.
    if (g.mode === 'up') Object.assign(g, {mode:'down', from:run.seconds, elapsed:0, since:Date.now(), expired:false});
    else Object.assign(g, {mode:'up', elapsed:run.down ? 0 : run.seconds, since:Date.now(), expired:false});
    if (g.mode === 'down' && !g.from) g.running = false;
    timerStore.saveGeneric(); update();
  }, 'timerMode');
  mode.setAttribute('aria-label', 'Count direction');
  // Flight timer and departure time, each with its start criteria.
  const flightValue = mk('output', 'timerReading'), departValue = mk('output', 'timerReading');
  flightValue.setAttribute('aria-label', 'Flight timer'); departValue.setAttribute('aria-label', 'Departure time');
  const criteria = (key, label) => {
    const b = utilKey(label, f[key], () => {f[key] = f[key] === 'In Air' ? 'Power On' : 'In Air'; timerStore.saveFlight(); render();}, 'criteria');
    return b;
  };
  const flightReset = utilKey('Flight Timer', 'Reset', () => {
    const t = aircraft?.flightTime; if (!Number.isFinite(t)) return;
    Object.assign(f, {reset:t, airReset:aircraft.airSec}); timerStore.saveFlight(); update();
  }, 'timerReset');
  flightReset.setAttribute('aria-label', 'Reset flight timer');
  const departReset = utilKey('Departure Time', 'Reset', () => {
    if (!aircraft) return;
    Object.assign(f, aircraft.flying ? {departUtc:aircraft.utc, departAfter:null} : {departUtc:null, departAfter:aircraft.liftoffs}); timerStore.saveFlight(); update();
  }, 'timerReset');
  departReset.setAttribute('aria-label', 'Reset departure time');
  grid.append(
    section('Generic Timer', value, start, reset, mode),
    section('Flight Timer', flightValue, criteria('criteria', 'Criteria'), flightReset),
    section('Departure Time', departValue, criteria('departCriteria', 'Criteria'), departReset));
  grid.querySelectorAll('.criteria')[0].setAttribute('aria-label', 'Flight timer criteria');
  grid.querySelectorAll('.criteria')[1].setAttribute('aria-label', 'Departure time criteria');
  const offline = mk('p', 'timerNote'); grid.append(offline);
  function update() {
    if (!value.isConnected) return false;
    const r = genericReading();
    value.lastChild.textContent = hms(r.seconds);
    value.classList.toggle('expired', g.mode === 'down' && !r.down && g.running);
    start.lastChild.textContent = g.running ? 'Stop' : 'Start';
    start.setAttribute('aria-label', g.running ? 'Stop generic timer' : 'Start generic timer');
    start.disabled = g.mode === 'down' && !g.from && !g.running;
    mode.lastChild.textContent = g.mode === 'up' ? 'Up' : 'Down';
    flightValue.textContent = hms(flightTimerSeconds(aircraft));
    departValue.textContent = utcClock(departureUtc(aircraft));
    offline.textContent = aircraft ? '' : 'X-Plane offline: flight timer and departure time need X-Plane.';
    return true;
  }
  update();
  const timer = setInterval(() => { if (!update()) clearInterval(timer); }, 250);
}

// ------------------------------------------------------------------------------------------------- Fuel Planning
const fuelPlan = {to:'Destination', sensors:true, values:{}};
let fuelSensors = null;
// Fuel shown in the unit chosen on the engine pages (US gallons or litres); stored in gallons.
const LITRES = 3.785411784;
const fuelInLitres = () => { try { return localStorage.getItem('panelFuelUnit') === 'L'; } catch { return false; } };
const fuelShown = gal => fuelInLitres() ? gal*LITRES : gal;
// Planning from present position: what the leg needs, what is left after it, and how far and long the fuel lasts.
function fuelResult({distance, fuel, flow, gs}) {
  const ok = v => Number.isFinite(v) && v >= 0;
  const r = {};
  if (ok(fuel) && ok(flow) && flow > 0) r.endurance = fuel/flow;
  if (r.endurance != null && ok(gs)) r.range = r.endurance*gs;
  if (ok(flow) && flow > 0 && ok(gs) && gs > 0) r.efficiency = gs/flow;
  if (ok(distance) && ok(flow) && ok(gs) && gs > 0) {
    r.required = distance/gs*flow;
    if (ok(fuel)) { r.after = fuel - r.required; if (flow > 0) r.reserve = r.after/flow; }
  }
  return r;
}
function fuelInputs() {
  const s = fuelPlan.sensors, a = aircraft;
  const distance = fuelPlan.to === 'Destination' ? a?.destDistance : a?.gpsFix ? a.distance : null;
  if (!s) return {distance, ...fuelPlan.values};
  return {distance, fuel:fuelSensors?.remaining, flow:fuelSensors?.flow, gs:Number.isFinite(a?.senseGs) ? a.senseGs*1.94384449 : NaN};
}
async function readFuelSensors() {
  try { const r = await fetch('/engines-state'); if (!r.ok) throw Error(); fuelSensors = (await r.json()).fuel; }
  catch { fuelSensors = null; }
}
function fuelPlanningPage(screen, grid) {
  el('title').textContent = 'Utilities – Fuel Planning';
  grid.classList.add('fuelGrid');
  const unit = () => fuelInLitres() ? 'L' : 'GAL', flowUnit = () => fuelInLitres() ? 'L/HR' : 'GPH';
  const destination = flightRoute?.fields?.ADES || aircraft?.airport || '';
  const to = utilKey('P.POS To', '', () => {fuelPlan.to = fuelPlan.to === 'Destination' ? 'Active Waypoint' : 'Destination'; render();}, 'fuelTo');
  to.setAttribute('aria-label', 'Plan to');
  const dist = mk('div', 'fuelDist', null, mk('small', '', 'Distance'), mk('b'), mk('i', '', 'NM'));
  const sensor = mk('button', 'windSensor fuelSensor', 'Use Sensor Data'); sensor.type = 'button';
  sensor.setAttribute('aria-pressed', String(fuelPlan.sensors));
  sensor.onclick = () => {
    // Turning sensors off keeps their last readings as a starting point for typed values.
    if (fuelPlan.sensors) { const i = fuelInputs(); for (const k of ['fuel', 'flow', 'gs']) if (Number.isFinite(i[k])) fuelPlan.values[k] = Math.round(i[k]*10)/10; }
    fuelPlan.sensors = !fuelPlan.sensors; render();
  };
  const entry = (k, caption, title, units) => utilKey(caption, '', () => {
    if (fuelPlan.sensors) return;
    const toShown = k === 'gs' ? 1 : fuelInLitres() ? LITRES : 1;
    numberEntry = {title:title + ' (' + units() + ')', unit:' ' + units(), dot:true, max:6,
      ok:v => /^\d{1,4}(\.\d?)?$/.test(v) && (k !== 'flow' && k !== 'gs' || +v > 0),
      apply:v => {fuelPlan.values[k] = +v/toShown;}};
    go('Number Entry');
  }, 'fuelIn');
  const keys = {fuel:entry('fuel', 'Est Fuel Remaining', 'Estimated Fuel Remaining', unit), flow:entry('flow', 'Fuel Flow', 'Fuel Flow', flowUnit),
    gs:entry('gs', 'Ground Speed', 'Ground Speed', () => 'KT')};
  grid.append(to, dist, sensor, keys.fuel, keys.flow, keys.gs);
  const results = mk('div', 'fuelResults');
  const r = {required:utilResult('Fuel Required', 'req'), after:utilResult('Fuel After Leg', 'after'), reserve:utilResult('Reserve After Leg', 'reserve'),
    range:utilResult('Range', 'range'), efficiency:utilResult('Efficiency', 'eff'), endurance:utilResult('Endurance', 'endur')};
  for (const c of Object.values(r)) results.append(c.c);
  const note = mk('p', 'windNote fuelNote', 'FOR PLANNING PURPOSES ONLY');
  screen.append(results, note);
  const clock = h => Number.isFinite(h) ? (h < 0 ? '-' : '') + hms(Math.abs(h)*3600).replace(/:\d\d$/, '') : '__:__';
  function update() {
    if (!to.isConnected) return false;
    const i = fuelInputs(), res = fuelResult(i), one = v => Number.isFinite(v) ? fuelShown(v).toFixed(1) : '___._';
    to.lastChild.textContent = fuelPlan.to === 'Destination' ? 'DEST ' + (destination || '____') : 'ACTV ' + (aircraft?.gpsFix || '____');
    dist.children[1].textContent = Number.isFinite(i.distance) ? i.distance.toFixed(1) : '___._';
    keys.fuel.lastChild.textContent = one(i.fuel) + ' ' + unit();
    keys.flow.lastChild.textContent = one(i.flow) + ' ' + flowUnit();
    keys.gs.lastChild.textContent = (Number.isFinite(i.gs) ? Math.round(i.gs) : '___') + ' KT';
    for (const k of Object.values(keys)) k.classList.toggle('sensed', fuelPlan.sensors);
    r.required.v.textContent = one(res.required); r.required.u.textContent = unit();
    r.after.v.textContent = one(res.after); r.after.u.textContent = unit();
    r.after.c.classList.toggle('short', res.after < 0); r.reserve.c.classList.toggle('short', res.reserve < 0);
    r.reserve.v.textContent = clock(res.reserve); r.reserve.u.textContent = 'H:MM';
    r.range.v.textContent = Number.isFinite(res.range) ? Math.round(res.range) : '___'; r.range.u.textContent = 'NM';
    r.efficiency.v.textContent = Number.isFinite(res.efficiency) ? (res.efficiency/(fuelInLitres() ? LITRES : 1)).toFixed(1) : '__._';
    r.efficiency.u.textContent = fuelInLitres() ? 'NM/L' : 'NM/GAL';
    r.endurance.v.textContent = clock(res.endurance); r.endurance.u.textContent = 'H:MM';
    return true;
  }
  update();
  const timer = setInterval(async () => {
    if (!to.isConnected) {clearInterval(timer); return;}
    if (fuelPlan.sensors) await readFuelSensors();
    update();
  }, 1000);
  if (fuelPlan.sensors) readFuelSensors().then(update);
}

// ------------------------------------------------------------------------------------------------- VCALC
// The vertical calculator: a descent at a chosen vertical speed that reaches a target altitude at (or an offset before
// or after) a waypoint of the X-Plane flight plan. Distances follow the flight plan legs from present position, using
// the GPS distance to the active waypoint; altitude is the pilot's altimeter and ground speed is X-Plane's.
const VCALC_DEFAULTS = {alt:1000, type:'Above WPT', vs:500, offset:0, after:false, messages:true};
const vcalc = (() => {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem('gtnVcalc')) || {}; } catch {}
  return {...VCALC_DEFAULTS, target:null, ...saved};
})();
const saveVcalc = () => {
  try { localStorage.setItem('gtnVcalc', JSON.stringify(vcalc)); } catch {}
  vcalcSaid.alt = !(vcalcResult().drop > vcalc.vs);  // a new target close below is not an approach to it
};
const nmBetween = (a, b) => {
  const rad = Math.PI/180, h = Math.sin((b.lat - a.lat)*rad/2)**2 + Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin((b.lon - a.lon)*rad/2)**2;
  return 6880.13*Math.asin(Math.sqrt(Math.min(1, h)));
};
// The waypoints still ahead, from the active one to the end of the flight plan, each with its distance along the route.
function vcalcWaypoints(a = aircraft, route = flightRoute) {
  const fix = a?.gpsFix;
  if (!fix || !Number.isFinite(a?.lat)) return [];
  const legs = (route?.legs || []).filter(l => l.id && Number.isFinite(l.lat) && Number.isFinite(l.lon) && (l.lat || l.lon));
  // With an approach active the GPS flies its legs (segment 2); otherwise the en route legs.
  const inApproach = !!a.procedure;
  let start = legs.findIndex(l => l.id === fix && (l.segment === 2) === inApproach);
  if (start < 0) start = legs.findIndex(l => l.id === fix);
  const here = Number.isFinite(a.distance) && a.distance > 0 ? a.distance : null;
  if (start < 0) {
    const d = route?.direct;
    return d?.id === fix ? [{id:fix, lat:d.lat, lon:d.lon, nm:here ?? nmBetween(a, d), last:true}] : [];
  }
  const out = [], procLegs = gpsPlan ? window.legs(gpsPlan.transition, gpsPlan.nav) : [];
  let nm = here ?? nmBetween(a, legs[start]);
  for (let i = start; i < legs.length; i++) {
    if (i > start) {
      if (legs[i].id === legs[i - 1].id) continue;  // The destination ends the en route list and starts the approach.
      nm += nmBetween(out.at(-1), legs[i]);
    }
    out.push({id:legs[i].id, lat:legs[i].lat, lon:legs[i].lon, nm, map:legs[i].segment === 2 && procLegs[legs[i].index]?.role === 'M'});
  }
  if (out.length) out.at(-1).last = true;
  return out;
}
// The chosen target, else the runway of the loaded approach (its missed approach point, not the end of the missed approach),
// else the last waypoint.
const vcalcTarget = (points, id) => points.find(p => p.id === id) || points.find(p => p.map) || points.at(-1);
// The profile for the current settings: what is left to descend and when to start.
function vcalcResult(s = vcalc, a = aircraft, route = flightRoute) {
  if (!a) return {status:'X-Plane offline'};
  const points = vcalcWaypoints(a, route);
  if (!points.length) return {status:'No active flight plan'};
  const target = vcalcTarget(points, s.target);
  const elevation = route?.elevations?.[target.id];
  const aboveWpt = s.type === 'Above WPT' && Number.isFinite(elevation);
  const targetMsl = s.alt + (aboveWpt ? elevation : 0);
  const altitude = Number.isFinite(a.senseAlt) && a.senseAlt !== 0 ? a.senseAlt : a.elevation/0.3048;
  const gs = a.senseGs*1.94384449;
  const after = s.after && !target.last;
  const distance = target.nm + (after ? 1 : -1)*s.offset;
  const r = {target:target.id, aboveWpt, targetMsl, distance};
  if (!(gs >= 35)) return {...r, status:'Ground speed below 35 kt'};
  if (distance <= 0) return {...r, status:'Target passed'};
  const drop = r.drop = altitude - targetMsl;
  if (Math.abs(drop) < 100) return {...r, status:'At target altitude'};
  if (drop < 0) return {...r, status:'Below target altitude'};
  r.vsRequired = -drop/(distance/gs*60);
  r.toTod = distance - drop/s.vs*gs/60;
  if (r.toTod > 0) return {...r, timeToTod:r.toTod/gs*3600, status:'Time to TOD'};
  return {...r, status:'Descend to target'};
}
// Called with every /cockpit reading: the unit's VCALC messages, when Display Messages is on.
// The altitude message is armed (alt false) once the aircraft is well above the target, so it comes on the way down only.
const vcalcSaid = {tod:false, alt:true};
function vcalcTick() {
  if (!vcalc.messages) return;
  const r = vcalcResult();
  if (r.timeToTod > 90 || !r.status?.startsWith('Time') && r.status !== 'Descend to target') vcalcSaid.tod = false;
  if (r.timeToTod <= 60 && !vcalcSaid.tod) { vcalcSaid.tod = true; utilityToast('VCALC: Approaching top of descent.'); }
  // Within a minute of the target altitude at the profile's vertical speed.
  const near = r.drop >= 100 && r.drop <= vcalc.vs;
  if (near && !vcalcSaid.alt) { vcalcSaid.alt = true; utilityToast('VCALC: Approaching target altitude.'); }
  if (r.drop > vcalc.vs) vcalcSaid.alt = false;
}
function vcalcPage(screen, grid) {
  el('title').textContent = 'Utilities – VCALC';
  grid.classList.add('vcalcGrid');
  const set = (k, v) => { vcalc[k] = v; saveVcalc(); };
  const altKey = utilKey('Target ALT', '', () => {
    numberEntry = {title:'Target Altitude (FT)', unit:' FT', max:5, ok:v => /^\d{1,5}$/.test(v) && +v <= 60000, apply:v => set('alt', +v)};
    go('Number Entry');
  }, 'vcalcIn');
  const typeKey = utilKey('Altitude Type', '', () => { set('type', vcalc.type === 'MSL' ? 'Above WPT' : 'MSL'); update(); }, 'vcalcIn');
  const vsKey = utilKey('VS Profile', '', () => {
    numberEntry = {title:'VS Profile (FPM)', unit:' FPM', max:4, ok:v => /^\d{1,4}$/.test(v) && +v >= 100 && +v <= 6000, apply:v => set('vs', +v)};
    go('Number Entry');
  }, 'vcalcIn');
  const offsetKey = utilKey('Offset', '', () => {
    numberEntry = {title:'Target Offset (NM)', unit:' NM', dot:true, max:4, ok:v => /^\d{1,2}(\.\d?)?$/.test(v), apply:v => set('offset', +v)};
    go('Number Entry');
  }, 'vcalcIn');
  const afterKey = utilKey('Before / After', '', () => { set('after', !vcalc.after); update(); }, 'vcalcIn');
  const targetKey = utilKey('Target Waypoint', '', () => {
    const points = vcalcWaypoints();
    if (!points.length) { utilityToast('VCALC needs an active flight plan or Direct-To.'); return; }
    const current = vcalcTarget(points, vcalc.target).id;
    pick('Target Waypoint', points.map(p => [p.id, p.id + '  ' + p.nm.toFixed(1) + ' NM']), current, v => set('target', v));
  }, 'vcalcIn');
  const messages = mk('button', 'windSensor vcalcMessages', 'Display Messages'); messages.type = 'button';
  messages.onclick = () => { set('messages', !vcalc.messages); update(); };
  const restore = utilKey('Restore', 'Defaults', () => { Object.assign(vcalc, VCALC_DEFAULTS); saveVcalc(); update(); }, 'vcalcRestore');
  restore.setAttribute('aria-label', 'Restore Defaults');
  grid.append(altKey, typeKey, vsKey, offsetKey, afterKey, targetKey, messages, restore);
  const results = mk('div', 'vcalcResults');
  const status = mk('div', 'vcalcStatus', null, mk('small', '', 'Status'), mk('b'), mk('span'));
  status.setAttribute('role', 'status'); status.setAttribute('aria-label', 'VCALC status');
  const vsReq = utilResult('VS Required', 'vsreq'), dist = utilResult('Distance to Target', 'tgtdist');
  results.append(status, vsReq.c, dist.c);
  screen.append(results, mk('p', 'windNote vcalcNote', 'FOR PLANNING PURPOSES ONLY'));
  function update() {
    if (!altKey.isConnected) return false;
    const r = vcalcResult(), points = vcalcWaypoints();
    const target = vcalcTarget(points, vcalc.target);
    const airport = target && Number.isFinite(flightRoute?.elevations?.[target.id]);
    altKey.lastChild.textContent = vcalc.alt.toLocaleString('en-US') + ' FT';
    // Above WPT needs a field elevation, so it is offered for airports only, as on the unit.
    typeKey.lastChild.textContent = vcalc.type === 'Above WPT' && target && !airport ? 'MSL' : vcalc.type;
    typeKey.disabled = !!target && !airport;
    vsKey.lastChild.textContent = '-' + vcalc.vs.toLocaleString('en-US') + ' FPM';
    offsetKey.lastChild.textContent = vcalc.offset.toFixed(1) + ' NM';
    afterKey.lastChild.textContent = vcalc.after && !target?.last ? 'After' : 'Before';
    afterKey.disabled = !!target?.last;
    targetKey.lastChild.textContent = target?.id || '_____';
    messages.setAttribute('aria-pressed', String(vcalc.messages));
    status.children[1].textContent = r.status;
    status.children[2].textContent = Number.isFinite(r.timeToTod) ? hms(r.timeToTod) : '';
    status.classList.toggle('descend', r.status === 'Descend to target');
    vsReq.v.textContent = Number.isFinite(r.vsRequired) ? Math.round(r.vsRequired).toLocaleString('en-US') : '____';
    vsReq.u.textContent = 'FPM';
    dist.v.textContent = Number.isFinite(r.distance) && r.distance > 0 ? r.distance.toFixed(1) : '___._';
    dist.u.textContent = 'NM';
    return true;
  }
  update();
  const timer = setInterval(() => { if (!update()) clearInterval(timer); }, 1000);
}
