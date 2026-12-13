// Display units for the engine pages (1 engine and 2 engines): °F or °C, US gallons or litres.
// X-Plane data stays in its own units (°F engine temperatures, °C outside air, US gallons); only what is shown changes,
// so bars, scales and limits keep their positions. The choice is saved on the device and shared by both pages.
'use strict';
const units = (() => {
  const LITRES_PER_GAL = 3.785411784;
  const load = (key, fallback, allowed) => { try { const v = localStorage.getItem(key); return allowed.includes(v) ? v : fallback; } catch { return fallback; } };
  const save = (key, value) => { try { localStorage.setItem(key, value); } catch {} };
  let temp = load('panelTempUnit', 'F', ['F', 'C']), fuel = load('panelFuelUnit', 'gal', ['gal', 'L']);
  const listeners = [];
  const api = {
    get temp() { return temp; },
    get fuel() { return fuel; },
    // A temperature read in °F (engine data), shown in the chosen unit.
    fromF: f => Number.isFinite(f) && temp === 'C' ? (f-32)/1.8 : f,
    // A temperature read in °C (outside air), shown in the chosen unit.
    fromC: c => Number.isFinite(c) && temp === 'F' ? c*1.8+32 : c,
    // A temperature difference (EGT spread) in °F.
    deltaF: d => Number.isFinite(d) && temp === 'C' ? d/1.8 : d,
    // A fuel quantity or flow read in US gallons.
    fromGal: g => Number.isFinite(g) && fuel === 'L' ? g*LITRES_PER_GAL : g,
    tempUnit: () => temp === 'C' ? '°C' : '°F',
    fuelUnit: () => fuel === 'L' ? 'L' : 'gal',
    flowUnit: () => fuel === 'L' ? 'L/h' : 'gph',
    set(next) {
      if (next.temp) temp = next.temp;
      if (next.fuel) fuel = next.fuel;
      save('panelTempUnit', temp); save('panelFuelUnit', fuel);
      sync(); listeners.forEach(fn => fn());
    },
    onChange: fn => listeners.push(fn),
  };
  // A key in the footer, left of full screen, shows the current units; tapping it opens a choice of each.
  let key, dialog;
  function sync() {
    if (!key) return;
    key.textContent = `${api.tempUnit()} · ${fuel === 'L' ? 'L' : 'GAL'}`;
    for (const b of dialog.querySelectorAll('[data-unit]')) b.setAttribute('aria-pressed', String(api[b.dataset.unit] === b.value));
  }
  addEventListener('DOMContentLoaded', () => {
    const style = document.createElement('style');
    style.textContent = `#unitsKey{position:fixed;z-index:2;right:calc(max(4px,env(safe-area-inset-right)) + 50px);bottom:max(0px,env(safe-area-inset-bottom));height:30px;min-height:0;margin:0;padding:0 10px;border:0;background:transparent;box-shadow:none;color:#bdc9d0;font:700 13px Panel,Arial,sans-serif;letter-spacing:.04em;touch-action:manipulation}
#unitsDialog{width:min(92vw,360px);padding:16px 18px;color:#fff;background:#15191d;border:1px solid #71808b;border-radius:8px;font:400 15px PanelText,Arial,sans-serif}#unitsDialog::backdrop{background:#0009}
#unitsDialog h2{margin:0 0 12px;font:700 18px Panel,Arial,sans-serif;letter-spacing:0;color:#fff}
#unitsDialog .seg{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin:6px 0 14px}
#unitsDialog .seg button,#unitsDialog form button{min-height:48px;margin:0;border:1px solid #61707c;border-radius:4px;background:#2b333b;color:#fff;font:700 17px Panel,Arial,sans-serif;touch-action:manipulation}
#unitsDialog .seg button[aria-pressed="true"]{background:#1f5f8f;border-color:#5fd7ff}
#unitsDialog form{display:flex;justify-content:flex-end}#unitsDialog form button{padding:0 22px;font-size:16px}`;
    document.head.append(style);
    key = document.createElement('button');
    key.type = 'button'; key.id = 'unitsKey'; key.setAttribute('aria-haspopup', 'dialog'); key.setAttribute('aria-label', 'Units');
    dialog = document.createElement('dialog');
    dialog.id = 'unitsDialog'; dialog.setAttribute('aria-labelledby', 'unitsTitle');
    dialog.innerHTML = '<h2 id="unitsTitle">Units</h2>' +
      '<div>Temperature</div><div class="seg" role="group" aria-label="Temperature"><button type="button" data-unit="temp" value="F">°F</button><button type="button" data-unit="temp" value="C">°C</button></div>' +
      '<div>Fuel</div><div class="seg" role="group" aria-label="Fuel"><button type="button" data-unit="fuel" value="gal">US gal</button><button type="button" data-unit="fuel" value="L">Litres</button></div>' +
      '<form method="dialog"><button>Done</button></form>';
    dialog.addEventListener('click', e => { const b = e.target.closest('[data-unit]'); if (b) api.set({[b.dataset.unit]:b.value}); });
    key.onclick = () => dialog.showModal();
    document.body.append(key, dialog);
    sync();
  });
  return api;
})();
