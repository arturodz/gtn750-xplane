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
  // Flight timer and departure time. `flightTime` is X-Plane's seconds since the flight was loaded, so the values survive a
  // reload of the page; `air` holds the flight time at lift-off while airborne, `banked` the seconds of earlier legs.
  const flight = load('gtnFlightTimer', {criteria:'In Air', departCriteria:'In Air', reset:0, air:null, banked:0, departUtc:null, last:null});
  return {generic, flight, saveGeneric: () => save('gtnGenericTimer', generic), saveFlight: () => save('gtnFlightTimer', flight)};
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
// Called with every /cockpit reading: follows lift-off and landing, and a newly loaded flight.
function flightTimersTick(a) {
  const f = timerStore.flight, t = a?.flightTime;
  if (!Number.isFinite(t)) return;
  const airborne = a.onGround === 0;
  // X-Plane restarts its flight time when a flight is loaded: the unit was powered off and on.
  if (f.last != null && t < f.last - 1) Object.assign(f, {reset:0, air:null, banked:0, departUtc:null});
  if (airborne && f.air == null) {
    f.air = t;
    if (f.departUtc == null && Number.isFinite(a.utc)) f.departUtc = a.utc;
  } else if (!airborne && f.air != null) {
    f.banked += Math.max(0, t - Math.max(f.air, f.reset)); f.air = null;
  }
  f.last = t; timerStore.saveFlight();
  if (timerStore.generic.mode === 'down' && timerStore.generic.running && !timerStore.generic.expired && !genericReading().down) {
    timerStore.generic.expired = true; timerStore.saveGeneric(); utilityToast('Timer expired.');
  }
}
function flightTimerSeconds(a) {
  const f = timerStore.flight, t = a?.flightTime;
  if (!Number.isFinite(t)) return NaN;
  if (f.criteria === 'Power On') return t - f.reset;
  return f.banked + (f.air != null ? t - Math.max(f.air, f.reset) : 0);
}
function departureUtc(a) {
  const f = timerStore.flight;
  if (f.departCriteria === 'Power On') return Number.isFinite(a?.utc) && Number.isFinite(a?.flightTime) ? a.utc - a.flightTime : NaN;
  return f.departUtc ?? NaN;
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
    Object.assign(f, {reset:t, banked:0}); if (f.air != null) f.air = t; timerStore.saveFlight(); update();
  }, 'timerReset');
  flightReset.setAttribute('aria-label', 'Reset flight timer');
  const departReset = utilKey('Departure Time', 'Reset', () => {
    f.departUtc = f.air != null && Number.isFinite(aircraft?.utc) ? aircraft.utc : null; timerStore.saveFlight(); update();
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
