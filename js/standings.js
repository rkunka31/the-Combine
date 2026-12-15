import { $, esc, fmt, team, record, pf, pa, maxpf, season, standings, playoffResults, teamCell } from './core.js';
import { draftOrder } from './draft.js';

const results = r => String(r?.metadata?.record || '');
const streak = r => {
  const m = String(r?.metadata?.streak || '').match(/^(\d+)([WL])$/i);
  return m ? { n: Number(m[1]), type: m[2].toUpperCase() } : null;
};
const efficiency = r => maxpf(r) ? pf(r) / maxpf(r) : 0;

function spark(r) {
  const seq = results(r);
  if (seq.length < 2) return '';
  let v = 0;
  const pts = [0, ...[...seq].map(c => (v += c === 'W' ? 1 : c === 'L' ? -1 : 0))];
  const lo = Math.min(...pts), hi = Math.max(...pts), w = 96, h = 26;
  const x = i => (i / (pts.length - 1)) * w, y = p => hi === lo ? h / 2 : h - ((p - lo) / (hi - lo)) * h;
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p).toFixed(1)}`).join('');
  const up = pts.at(-1) >= pts[Math.max(0, pts.length - 9)];
  return `<svg class="spark ${up ? 'up' : 'down'}" viewBox="-2 -2 ${w + 4} ${h + 4}" aria-label="Season win trend"><path d="${d}"/></svg>`;
}

function form(r) {
  const last = results(r).slice(-8);
  return last ? `<span class="form">${[...last].map(c => `<i class="${c === 'W' ? 'w' : 'l'}">${c}</i>`).join('')}</span>` : '';
}

export function statusInfo(row, sea = season()) {
  const { place, outIn } = playoffResults();
  const id = row.r.roster_id;
  if (row.status === 'out') return { cls: 'out', label: sea.regDone ? 'Eliminated' : 'Outside' };
  if (place.get(id) === 1) return { cls: 'champ', label: 'Champion' };
  if (place.has(id)) return { cls: 'done', label: `Finished ${place.get(id)}${place.get(id) === 2 ? 'nd' : place.get(id) === 3 ? 'rd' : 'th'}` };
  if (outIn.has(id)) return { cls: 'done', label: `Out in round ${outIn.get(id)}` };
  if (row.status === 'bye') return { cls: 'bye', label: sea.regDone ? 'First-round bye' : 'Bye line' };
  return { cls: 'playoff', label: sea.regDone ? 'Playoffs' : 'Playoff line' };
}

function trends(rows) {
  const by = (f, dir = 1) => [...rows].sort((a, b) => dir * (f(b.r) - f(a.r)))[0]?.r;
  const hot = [...rows].filter(x => streak(x.r)?.type === 'W').sort((a, b) => streak(b.r).n - streak(a.r).n)[0]?.r;
  const cold = [...rows].filter(x => streak(x.r)?.type === 'L').sort((a, b) => streak(b.r).n - streak(a.r).n)[0]?.r;
  const sea = season();
  const leader = rows[0]?.r;
  const eff = by(efficiency), bench = by(r => maxpf(r) - pf(r)), unlucky = by(pa);
  const cards = [
    leader && [sea.regDone ? 'Regular-season winner' : 'Regular-season leader', leader, `${record(leader)} · ${sea.regDone ? 'earns 10% of the pool' : 'on track for 10% of the pool'}`],
    hot && ['Hottest team', hot, `${streak(hot).n} straight wins`],
    cold && ['Coldest team', cold, `${streak(cold).n} straight losses`],
    eff && ['Sharpest lineups', eff, `${fmt(efficiency(eff) * 100)}% of max points started`],
    bench && ['Most left on bench', bench, `${fmt(maxpf(bench) - pf(bench))} pts unused`],
    unlucky && ['Toughest schedule', unlucky, `${fmt(pa(unlucky))} pts against`],
  ].filter(Boolean);
  return `<div class="trend-grid">${cards.map(([label, r, sub]) => `<div class="trend-card"><span>${label}</span><strong>${esc(team(r))}</strong><small>${esc(sub)}</small></div>`).join('')}</div>`;
}

export function renderStandings() {
  const sea = season();
  const rows = standings();
  const pfRank = new Map([...rows].sort((a, b) => pf(b.r) - pf(a.r)).map((x, i) => [x.r.roster_id, i + 1]));
  const picks = new Map(draftOrder().map(x => [x.r.roster_id, x.slot]));
  const body = [];
  rows.forEach((x, i) => {
    const st = statusInfo(x, sea);
    const gap = pfRank.get(x.r.roster_id) - x.seed;
    const luck = gap >= 3 ? '<span class="tag lucky" title="Record well ahead of scoring rank">Lucky</span>' : gap <= -3 ? '<span class="tag unlucky" title="Scoring rank well ahead of record">Unlucky</span>' : '';
    const note = x.status === 'out' ? `<span class="tag pick">${sea.year + 1} pick ${picks.get(x.r.roster_id)}</span>` : '';
    const s = streak(x.r);
    body.push(`<tr class="row-${st.cls}">
      <td class="seed">${x.seed}</td><td>${teamCell(x.r)}</td>
      <td><span class="status ${st.cls}">${st.label}</span></td>
      <td class="num strong">${record(x.r)}</td><td class="num">${fmt(pf(x.r))}<small>#${pfRank.get(x.r.roster_id)}</small></td>
      <td class="num">${fmt(pa(x.r))}</td><td class="num">${fmt(maxpf(x.r))}</td><td class="num">${fmt(efficiency(x.r) * 100, 0)}%</td>
      <td><div class="trend-cell">${spark(x.r)}${form(x.r)}</div></td><td class="num">${s ? `<span class="streak ${s.type === 'W' ? 'w' : 'l'}">${s.n}${s.type}</span>` : '—'}</td>
      <td>${luck}${note}</td></tr>`);
    const next = rows[i + 1];
    if (next && x.status !== next.status) {
      const label = x.status === 'bye' ? `Top ${x.seed}: first-round bye` : x.status === 'playoff' ? `Top ${x.seed}: playoffs` : '';
      if (label) body.push(`<tr class="cutline"><td colspan="11">${label}</td></tr>`);
    }
  });
  $('#standings-output').innerHTML = `${trends(rows)}
    <div class="panel"><div class="panel-head"><div><p class="kicker">${sea.year} · ${sea.regDone ? 'FINAL REGULAR SEASON' : `THROUGH WEEK ${sea.lastScored || sea.week}`}</p><h2>League table</h2></div>
    <p class="panel-note">Records include the weekly median game. Form shows the last 8 results; the line tracks wins minus losses all season. Lucky/Unlucky flags teams whose record rank is 3+ spots away from their points rank.</p></div>
    <div class="table-wrap"><table class="data-table standings-table"><thead><tr><th>#</th><th>Team</th><th>Status</th><th class="num">Record</th><th class="num">PF</th><th class="num">PA</th><th class="num">Max PF</th><th class="num">Eff.</th><th>Trend</th><th class="num">Streak</th><th>Notes</th></tr></thead>
    <tbody>${body.join('')}</tbody></table></div></div>`;
}
