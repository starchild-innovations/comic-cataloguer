import { openModal } from './modal.js';
import { getSettings, updateSettings, applyTheme } from './settings.js';

export function openSettingsDialog() {
  const s = getSettings();
  const body = document.createElement('div');

  body.appendChild(selectField('Theme', 'theme', s.theme, [
    { v: 'dark', l: 'Dark' },
    { v: 'light', l: 'Light' }
  ]));

  body.appendChild(selectField('Pricing mode', 'pricingMode', s.pricingMode, [
    { v: '', l: "App default (PRICE_HEURISTIC in .env, else Balanced)" },
    { v: 'conservative', l: 'Conservative' },
    { v: 'balanced', l: 'Balanced' },
    { v: 'aggressive', l: 'Aggressive' }
  ]));

  body.appendChild(checkboxField('Auto-enrich on import', 'autoEnrichOnImport', s.autoEnrichOnImport));

  body.appendChild(numberField('Default condition (1–10)', 'defaultCondition', s.defaultCondition, 1, 10));
  body.appendChild(numberField('Page size', 'pageSize', s.pageSize, 10, 200));

  const note = document.createElement('p');
  note.className = 'muted';
  note.style.cssText = 'margin-top:14px; font-size:12px';
  note.textContent = 'Server-side settings (OpenAI key, daily quota, OCR) are configured in .env and require a restart.';
  body.appendChild(note);

  const footer = document.createElement('div');
  const cancel = btn('Cancel', 'btn-secondary');
  const save = btn('Save', '');
  footer.append(cancel, save);
  footer.style.cssText = 'display:flex; gap:8px';

  const m = openModal({ title: 'Settings', body, footer });

  cancel.addEventListener('click', () => m.close());
  save.addEventListener('click', () => {
    const get = n => body.querySelector(`[name=${n}]`);
    const patch = {
      theme: get('theme').value,
      pricingMode: get('pricingMode').value,
      pricingModeChosen: !!get('pricingMode').value,
      autoEnrichOnImport: get('autoEnrichOnImport').checked,
      defaultCondition: clamp(Number(get('defaultCondition').value), 1, 10),
      pageSize: clamp(Number(get('pageSize').value), 10, 200)
    };
    updateSettings(patch);
    applyTheme(patch.theme);
    m.close();
  });
}

function selectField(label, name, value, options) {
  const wrap = document.createElement('div');
  wrap.className = 'field';
  const lab = document.createElement('label');
  lab.className = 'label';
  lab.htmlFor = `set-${name}`;
  lab.textContent = label;
  const sel = document.createElement('select');
  sel.className = 'input';
  sel.name = name;
  sel.id = `set-${name}`;
  options.forEach(({ v, l }) => {
    const o = document.createElement('option');
    o.value = v; o.textContent = l;
    if (v === value) o.selected = true;
    sel.appendChild(o);
  });
  wrap.append(lab, sel);
  return wrap;
}

function numberField(label, name, value, min, max) {
  const wrap = document.createElement('div');
  wrap.className = 'field';
  const lab = document.createElement('label');
  lab.className = 'label';
  lab.htmlFor = `set-${name}`;
  lab.textContent = label;
  const i = document.createElement('input');
  i.type = 'number'; i.className = 'input'; i.name = name; i.id = `set-${name}`;
  i.value = String(value); i.min = String(min); i.max = String(max);
  wrap.append(lab, i);
  return wrap;
}

function checkboxField(label, name, value) {
  const wrap = document.createElement('label');
  wrap.className = 'field';
  wrap.style.cssText = 'display:flex; align-items:center; gap:8px; cursor:pointer';
  const i = document.createElement('input');
  i.type = 'checkbox'; i.name = name; i.checked = !!value;
  i.style.cssText = 'width:auto; margin:0';
  const t = document.createElement('span');
  t.textContent = label;
  wrap.append(i, t);
  return wrap;
}

function btn(text, cls) {
  const b = document.createElement('button');
  if (cls) b.className = cls;
  b.textContent = text;
  return b;
}

function clamp(n, lo, hi) {
  if (!Number.isFinite(n)) return lo;
  return Math.max(lo, Math.min(hi, n));
}
