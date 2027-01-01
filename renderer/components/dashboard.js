import * as API from './api.js';
import { openModal } from './modal.js';

export async function openDashboard() {
  const body = document.createElement('div');
  body.textContent = 'Loading…';
  const m = openModal({ title: 'Dashboard', body });

  let r;
  try { r = await API.stats(); } catch { r = { ok: false }; }
  if (!r.ok) {
    body.textContent = r.error || 'Could not load the dashboard. Check that the app is still running, then open it again.';
    return;
  }
  const s = r.data;
  body.replaceChildren();

  // Top stats row
  const grid = document.createElement('div');
  grid.className = 'dashboard-grid';
  grid.append(
    statCard('Comics', s.total),
    statCard('Priced', s.priced),
    statCard('Total est. value', `$${Math.round(s.totalValue || 0)}`),
    statCard('Publishers', s.publisherCount ?? 0)
  );
  body.appendChild(grid);

  // By status
  if (s.byStatus?.length) {
    body.appendChild(sectionHeader('By status'));
    body.appendChild(barList(s.byStatus.map(x => ({ label: x._id || 'unknown', value: x.count }))));
  }

  // By publisher
  if (s.byPublisher?.length) {
    body.appendChild(sectionHeader('By publisher (top 20)'));
    body.appendChild(barList(s.byPublisher.map(x => ({
      label: x._id || 'Unknown',
      value: x.count,
      sub: x.value ? `$${Math.round(x.value)}` : ''
    }))));
  }

  // By year (histogram)
  if (s.byYear?.length) {
    body.appendChild(sectionHeader('By year'));
    body.appendChild(barList(s.byYear.map(x => ({ label: x._id || '—', value: x.count }))));
  }
}

function statCard(label, value) {
  const c = document.createElement('div');
  c.className = 'stat-card';
  const v = document.createElement('div');
  v.className = 'v';
  v.textContent = String(value);
  const k = document.createElement('div');
  k.className = 'k';
  k.textContent = label;
  c.append(v, k);
  return c;
}

function sectionHeader(text) {
  const h = document.createElement('h3');
  h.textContent = text;
  h.style.cssText = 'margin:18px 0 6px; font-size:14px';
  return h;
}

function barList(rows) {
  const max = Math.max(1, ...rows.map(r => r.value));
  const wrap = document.createElement('div');
  wrap.className = 'bar-list';
  rows.forEach(r => {
    const row = document.createElement('div');
    row.className = 'bar-row';

    const label = document.createElement('span');
    label.textContent = r.label;
    label.title = r.label;
    label.style.cssText = 'overflow:hidden; text-overflow:ellipsis; white-space:nowrap';

    const bg = document.createElement('div');
    bg.className = 'bar-bg';
    const fill = document.createElement('div');
    fill.className = 'bar-fill';
    fill.style.width = `${(r.value / max) * 100}%`;
    bg.appendChild(fill);

    const val = document.createElement('span');
    val.textContent = r.sub ? `${r.value} • ${r.sub}` : String(r.value);
    val.style.cssText = 'font-variant-numeric: tabular-nums; color: var(--muted)';

    row.append(label, bg, val);
    wrap.appendChild(row);
  });
  return wrap;
}
