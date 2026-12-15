import { S, $, esc, fmt, money, team, record, maxpf, season, standings, playoffResults, weeksPlayed, nextWaiverDeadline, teamCell, pickLabel } from './core.js';
import { statusInfo } from './standings.js';
import { latestRecap } from './report.js';
import { draftPreview } from './draft.js';
import { ledgerSummary } from './ledger.js';

function phaseCopy(sea) {
  const { started } = playoffResults();
  if (sea.phase === 'complete') return ['Season complete.', `The ${sea.year} title is decided. Rookie draft prep starts now.`];
  if (sea.phase === 'playoffs') return started
    ? ['Playoffs are live.', `Six teams entered. The bracket, the draft order and the prize pool all settle over the next few weeks.`]
    : ['The regular season is over.', `Six teams made the playoffs, two earned byes, and the ${sea.year + 1} draft order is set for the other eight.`];
  if (sea.phase === 'regular') return [`Week ${sea.week} is on.`, 'Standings, weekly recaps and the playoff race, updated from Sleeper.'];
  return ['The league office is open.', 'Offseason mode. Draft capital, the charter and the ledger are all here.'];
}

function tiles(sea, rows, recap, picks, cash) {
  const leader = rows[0]?.r;
  const tile = (view, kicker, title, stat) => `<button class="nav-tile" data-jump="${view}"><span class="kicker">${kicker}</span><strong>${title}</strong><small>${stat}</small><i>→</i></button>`;
  return `<div class="tile-grid">
    ${tile('standings', 'THE TABLE', 'Standings', leader ? `${esc(team(leader))} leads at ${record(leader)}` : 'Live league table')}
    ${tile('report', 'WEEKLY', 'League Report', recap ? esc(recap.heading) : 'Recaps resume with games')}
    ${tile('draft', `${sea.year + 1} ROOKIE DRAFT`, 'Draft room', picks[0] ? `1.01 belongs to ${esc(team(picks[0].holder))}` : 'Order and future picks')}
    ${tile('analytics', 'DATA LAB', 'Analytics', `${weeksPlayed().length} weeks of scoring`)}
    ${tile('ledger', 'TREASURY', 'Ledger', cash ? `${money(cash.held)} held · ${money(cash.pool)} pool` : 'Fees and payouts')}
    ${tile('charter', 'RULES', 'Charter', 'Search every rule and bylaw')}
  </div>`;
}

function playoffHTML(sea, rows) {
  const field = rows.filter(x => x.status !== 'out');
  const bubble = rows.find(x => x.status === 'out');
  return `<section class="panel"><div class="panel-head"><div><p class="kicker">${sea.regDone ? 'PLAYOFF FIELD' : 'PLAYOFF RACE'}</p><h2>Playoff picture</h2></div><button class="text-button" data-jump="standings">Full table →</button></div>
    <ol class="seed-list">${field.map(x => { const st = statusInfo(x, sea); return `<li><span class="seed-no">${x.seed}</span>${teamCell(x.r, record(x.r))}<span class="status ${st.cls}">${st.label}</span></li>`; }).join('')}</ol>
    ${bubble ? `<p class="panel-foot">${sea.regDone ? 'First team out' : 'On the bubble'}: <strong>${esc(team(bubble.r))}</strong> (${record(bubble.r)})</p>` : ''}</section>`;
}

function deskHTML(recap) {
  return `<section class="panel desk"><div class="panel-head"><div><p class="kicker">COMMISSIONER'S DESK</p><h2>${recap ? esc(recap.heading) : 'Weekly recap'}</h2></div><button class="text-button" data-jump="report">Read the roast →</button></div>
    <div class="desk-body">${recap ? `<p class="lead">${esc(recap.headline)}</p><p class="quote"><span class="kicker">STAT OF THE WEEK</span>${esc(recap.stat)}</p>` : '<p class="lead">Recaps return once games are scored.</p>'}</div></section>`;
}

function draftHTML(sea, picks) {
  return `<section class="panel"><div class="panel-head"><div><p class="kicker">${sea.year + 1} ROOKIE DRAFT</p><h2>On the clock first</h2></div><button class="text-button" data-jump="draft">Draft room →</button></div>
    <ol class="pick-list">${picks.map(x => `<li><span class="pick-no">${pickLabel(1, x.slot)}</span>${teamCell(x.holder, x.holder.roster_id !== x.r.roster_id ? `via ${team(x.r)}` : `MaxPF ${fmt(maxpf(x.r))}`)}</li>`).join('')}</ol></section>`;
}

function datesHTML(sea, cash) {
  const waiver = nextWaiverDeadline().toLocaleDateString('en-CA', { weekday: 'short', month: 'short', day: 'numeric' });
  const items = [
    ['Waivers', `${waiver}, 9:00 AM`],
    ['Playoffs', `Weeks ${sea.playoffStart}–${sea.playoffStart + 2}`],
    ['Prize pool', cash ? `${money(cash.pool)} · ${cash.due.length ? `${cash.due.length} payout${cash.due.length === 1 ? '' : 's'} owed` : 'nothing owed yet'}` : '—'],
    ['Rookie draft', `${sea.year + 1}, 3 linear rounds`],
  ];
  return `<section class="panel dates"><div class="panel-head"><div><p class="kicker">KEY DATES</p><h2>Calendar</h2></div><button class="text-button" data-jump="ledger">Ledger →</button></div>
    <dl class="date-list">${items.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl></section>`;
}

export function renderDashboard() {
  const sea = season();
  const rows = standings();
  const recap = latestRecap();
  const picks = draftPreview(5);
  const cash = S.ledger ? ledgerSummary() : null;
  const [headline, sub] = phaseCopy(sea);
  $('#dashboard-output').innerHTML = `
    <section class="hero shell">
      <div class="hero-copy"><p class="eyebrow">THE COMBINE · ${sea.year} SEASON · 14-TEAM DYNASTY</p><h1>${esc(headline)}</h1><p class="hero-text">${esc(sub)}</p>
        <div class="hero-actions"><button class="primary-button" data-jump="standings">Standings</button><button class="secondary-button" data-jump="draft">${sea.year + 1} draft order</button><button class="secondary-button" data-jump="report">This week's roast</button></div></div>
      <div class="hero-board"><span class="kicker">LEAGUE STATUS</span><strong>${sea.phase === 'playoffs' ? 'Playoffs' : sea.phase === 'regular' ? `Week ${sea.week}` : sea.phase === 'complete' ? 'Final' : 'Offseason'}</strong>
        <div class="board-grid"><div><span>Teams</span><b>${S.rosters.length}</b></div><div><span>Playoff spots</span><b>${sea.playoffTeams}</b></div><div><span>Weeks scored</span><b>${weeksPlayed().length}</b></div></div></div>
    </section>
    <div class="shell">${tiles(sea, rows, recap, picks, cash)}
      <div class="dash-grid">${playoffHTML(sea, rows)}${deskHTML(recap)}${draftHTML(sea, picks)}${datesHTML(sea, cash)}</div></div>`;
}
