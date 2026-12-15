import { S, $, esc, fmt, team, standings, weeksPlayed } from './core.js';

export function renderAnalytics() {
  const out = $('#analytics-output'), sum = $('#analytics-summary');
  const played = weeksPlayed();
  out.classList.remove('loading-block');
  if (!played.length) {
    sum.innerHTML = '';
    out.innerHTML = '<div class="empty-state">Scoring data appears once games are played.</div>';
    return;
  }
  const rows = standings().map(({ r }) => {
    const weekly = played.map(w => Number(w.data.find(m => m.roster_id === r.roster_id)?.points || 0));
    const total = weekly.reduce((s, v) => s + v, 0);
    return { r, total, avg: total / weekly.length, best: Math.max(...weekly) };
  }).sort((a, b) => b.total - a.total);
  const max = Math.max(...rows.map(x => x.total), 1);
  const bestWeek = [...rows].sort((a, b) => b.best - a.best)[0];
  sum.innerHTML = `<div class="stat-card"><span>Weeks scored</span><strong>${played.length}</strong><small>Through Week ${played.at(-1).week}</small></div>
    <div class="stat-card"><span>Top scorer</span><strong>${esc(team(rows[0].r))}</strong><small>${fmt(rows[0].total)} pts · ${fmt(rows[0].avg)}/wk</small></div>
    <div class="stat-card"><span>Best single week</span><strong>${esc(team(bestWeek.r))}</strong><small>${fmt(bestWeek.best)} pts</small></div>`;
  out.innerHTML = `<div class="panel-head"><div><p class="kicker">${S.league.season} SEASON</p><h2>Points scored</h2></div></div><div class="bars">${rows.map(x => `
    <div class="bar-row"><div class="bar-label"><strong>${esc(team(x.r))}</strong><span>${fmt(x.total)} <small>· ${fmt(x.avg)}/wk</small></span></div>
    <div class="bar"><i style="width:${Math.round(x.total / max * 100)}%"></i></div></div>`).join('')}</div>`;
}
