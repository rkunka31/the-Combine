import { S, $, esc, toast, fmt, team, teamCell, avatar, standings, season, weeksPlayed, rosterById, wins, losses, ties, pf, maxpf, ordinal } from './core.js';

// ---- Players and lineups ------------------------------------------------------

const POS = ['QB', 'RB', 'WR', 'TE'];
const FLEX = { FLEX: ['RB', 'WR', 'TE'], SUPER_FLEX: ['QB', 'RB', 'WR', 'TE'], REC_FLEX: ['WR', 'TE'], WRRB_FLEX: ['RB', 'WR'] };
const BENCH = new Set(['BN', 'IR', 'TAXI']);
const isDef = pid => /^[A-Z]{2,3}$/.test(pid);

// Lineup eligibility comes from fantasy_positions (a DB can be WR-eligible, a FB is RB-eligible).
const eligibleFor = pid => {
  const p = S.players?.[pid];
  if (p) return p.fantasy_positions?.length ? p.fantasy_positions : p.position ? [p.position] : [];
  return isDef(pid) ? ['DEF'] : [];
};
// Display position: the first fantasy position that is a standard offensive slot, if any.
const posOf = pid => {
  const el = eligibleFor(pid);
  return el.find(x => POS.includes(x)) || el[0] || null;
};
const playerName = pid => {
  const p = S.players?.[pid];
  if (!p) return isDef(pid) ? `${pid} D/ST` : `Player #${pid}`;
  return p.first_name && p.last_name ? `${p.first_name[0]}. ${p.last_name}` : p.full_name || pid;
};
const lineupSlots = () => (S.league.roster_positions || []).filter(s => !BENCH.has(s));
const eligible = slot => FLEX[slot] || [slot];

// A starter's position, falling back to the fixed slot they filled when the player record is missing.
function starterPos(m, pid, i) {
  const known = posOf(pid);
  if (known) return known;
  const slot = lineupSlots()[i];
  return slot && !FLEX[slot] ? slot : 'Other';
}

// Best possible lineup from the players on the roster that week. Fixed slots fill first, then the
// flex slots from most to least restrictive, which is optimal for nested flex eligibility.
function optimalScore(m) {
  const pts = m.players_points || {};
  const pool = (m.players || []).map(pid => {
    const i = (m.starters || []).indexOf(pid);
    const el = eligibleFor(pid);
    return { pid, el: el.length ? el : i >= 0 ? [starterPos(m, pid, i)] : [], pts: Number(pts[pid] || 0) };
  }).filter(p => p.el.length).sort((a, b) => b.pts - a.pts);
  const order = lineupSlots().map(eligible).sort((a, b) => a.length - b.length);
  const used = new Set();
  let total = 0;
  order.forEach(el => {
    const p = pool.find(x => !used.has(x.pid) && x.el.some(pos => el.includes(pos)));
    if (p) { used.add(p.pid); total += p.pts; }
  });
  // Never report a perfect lineup below what was actually scored (covers unknown positions).
  return Math.max(total, Number(m.points || 0));
}

// ---- Season model ---------------------------------------------------------------

const tally = (rec, a, b) => { if (a > b) rec.w++; else if (a < b) rec.l++; else rec.t++; };
const pct = rec => (rec.w + rec.t / 2) / Math.max(1, rec.w + rec.l + rec.t);
const recStr = rec => `${rec.w}-${rec.l}${rec.t ? `-${rec.t}` : ''}`;
const mean = a => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length);
const sd = a => { const m = mean(a); return Math.sqrt(mean(a.map(v => (v - m) ** 2))); };

function buildModel() {
  const sea = season();
  const weeks = weeksPlayed().filter(w => w.week <= sea.regWeeks);
  const teams = new Map(S.rosters.map(r => [r.roster_id, {
    id: r.roster_id, r, scores: [], ap: { w: 0, l: 0, t: 0 }, pm: { w: 0, l: 0, t: 0 },
    boom: 0, bust: 0, pos: {}, players: {}, starterPts: 0,
  }]));
  const games = [];

  weeks.forEach(w => {
    const rows = w.data.filter(m => teams.has(m.roster_id));
    const opt = new Map(rows.map(m => [m.roster_id, optimalScore(m)]));
    rows.forEach(m => {
      const t = teams.get(m.roster_id), score = Number(m.points || 0);
      t.scores.push(score);
      rows.forEach(o => {
        if (o === m) return;
        tally(t.ap, score, Number(o.points || 0));
        tally(t.pm, opt.get(m.roster_id), Number(o.points || 0));
      });
      (m.starters || []).forEach((pid, i) => {
        if (!pid || pid === '0') return;
        const p = Number(m.starters_points?.[i] || 0), pos = starterPos(m, pid, i);
        t.pos[pos] = (t.pos[pos] || 0) + p;
        t.players[pid] = (t.players[pid] || 0) + p;
        t.starterPts += p;
      });
    });
    if (rows.length >= 8) {
      const ranked = [...rows].sort((a, b) => b.points - a.points);
      ranked.slice(0, 3).forEach(m => teams.get(m.roster_id).boom++);
      ranked.slice(-3).forEach(m => teams.get(m.roster_id).bust++);
    }
    const byMatch = new Map();
    rows.forEach(m => { if (m.matchup_id != null) byMatch.set(m.matchup_id, [...(byMatch.get(m.matchup_id) || []), m]); });
    byMatch.forEach(pair => {
      if (pair.length === 2) games.push({ week: w.week, a: pair[0].roster_id, b: pair[1].roster_id, pa: Number(pair[0].points || 0), pb: Number(pair[1].points || 0) });
    });
  });

  teams.forEach(t => {
    const g = wins(t.r) + losses(t.r) + ties(t.r);
    t.games = g;
    t.apPct = pct(t.ap);
    t.pmPct = pct(t.pm);
    t.luck = wins(t.r) + ties(t.r) / 2 - t.apPct * g;
    t.lineupCost = (t.pmPct - t.apPct) * g;
    t.perfection = maxpf(t.r) ? pf(t.r) / maxpf(t.r) : 0;
    t.avg = mean(t.scores);
    t.sd = sd(t.scores);
    t.floor = t.scores.length ? Math.min(...t.scores) : 0;
    t.ceiling = t.scores.length ? Math.max(...t.scores) : 0;
  });
  return { sea, weeks, teams: [...teams.values()], games };
}

// ---- Sections -------------------------------------------------------------------

const signed = (v, d = 1) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${fmt(Math.abs(v), d)}`;
const pctStr = v => `${fmt(v * 100, 1)}%`;
const SORTS = {
  ap: ['No-luck', (a, b) => b.apPct - a.apPct],
  pm: ['Perfect manager', (a, b) => b.pmPct - a.pmPct],
  luck: ['Luck', (a, b) => b.luck - a.luck],
};
let perfectSort = 'ap';

function perfectRows(M) {
  const actualRank = new Map(standings().map(x => [x.r.roster_id, x.seed]));
  return [...M.teams].sort(SORTS[perfectSort][1]).map((t, i) => {
    const move = actualRank.get(t.id) - (i + 1);
    const moveTag = move > 0 ? `<small class="up">▲${move}</small>` : move < 0 ? `<small class="down">▼${-move}</small>` : '<small>—</small>';
    return `<tr>
      <td class="seed">${i + 1}</td>
      <td>${teamCell(t.r)}</td>
      <td class="num">${wins(t.r)}-${losses(t.r)}${ties(t.r) ? `-${ties(t.r)}` : ''}<small>${ordinal(actualRank.get(t.id))} in standings ${moveTag}</small></td>
      <td class="num strong">${recStr(t.ap)}<small>${pctStr(t.apPct)}</small></td>
      <td class="num ${t.luck >= 0.5 ? 'pos' : t.luck <= -0.5 ? 'neg' : ''}">${signed(t.luck)}<small>${t.luck >= 0.5 ? 'lucky' : t.luck <= -0.5 ? 'unlucky' : 'fair'}</small></td>
      <td class="num strong">${recStr(t.pm)}<small>${pctStr(t.pmPct)}</small></td>
      <td class="num">${fmt(t.lineupCost)}<small>wins</small></td>
      <td class="num">${pctStr(t.perfection)}<small>of max pts</small></td>
    </tr>`;
  }).join('');
}

function perfectSection(M) {
  return `<section class="panel lab-section" id="lab-perfect">
    <div class="panel-head"><div><p class="kicker">Manager perfection</p><h2>The luck-free table</h2></div>${shareButton('lab-perfect')}
      <div class="seg" data-perfect-sort>${Object.entries(SORTS).map(([k, [l]]) => `<button data-sort="${k}" class="${k === perfectSort ? 'active' : ''}">${l}</button>`).join('')}</div></div>
    <p class="panel-note lab-note"><strong>No-luck record:</strong> your score against every other team, every week. It removes schedule luck. <strong>Luck:</strong> actual wins minus the wins that no-luck record predicts. <strong>Perfect manager:</strong> the no-luck record if you had started your best possible lineup every week. <strong>Lineup cost:</strong> wins lost to start/sit calls.</p>
    <div class="table-wrap"><table class="data-table lab-table"><thead><tr><th>#</th><th>Team</th><th class="num">Actual</th><th class="num">No-luck</th><th class="num">Luck</th><th class="num">Perfect manager</th><th class="num">Lineup cost</th><th class="num">Perfection</th></tr></thead>
    <tbody id="perfect-body">${perfectRows(M)}</tbody></table></div>
    <p class="panel-foot">Regular season, Weeks 1–${M.weeks.at(-1).week}. Actual records include the weekly median game. Arrows compare each team’s rank in this table with its place in the real standings.</p>
  </section>`;
}

function positionSection(M) {
  const order = [...POS, ...['K', 'DEF', 'Other'].filter(p => M.teams.some(t => t.pos[p]))];
  const league = {};
  M.teams.forEach(t => order.forEach(p => { league[p] = (league[p] || 0) + (t.pos[p] || 0); }));
  const leagueTotal = order.reduce((s, p) => s + league[p], 0) || 1;
  const bar = (pos, total) => `<div class="stack">${order.filter(p => pos[p] > 0).map(p => {
    const share = pos[p] / total;
    return `<i class="pos-${p.toLowerCase()}" style="flex-grow:${share}" title="${p}: ${fmt(pos[p])} pts (${pctStr(share)})">${share >= 0.12 ? p : ''}</i>`;
  }).join('')}</div>`;
  const rows = [...M.teams].sort((a, b) => b.starterPts - a.starterPts).map(t => {
    const total = t.starterPts || 1;
    const [topPid, topPts] = Object.entries(t.players).sort((a, b) => b[1] - a[1])[0] || [];
    const top = topPid ? topPts / total : 0;
    return `<tr><td>${teamCell(t.r, `${fmt(t.starterPts)} starter pts`)}</td><td class="stack-cell">${bar(t.pos, total)}</td>
      ${POS.map(p => `<td class="num">${pctStr((t.pos[p] || 0) / total)}</td>`).join('')}
      <td>${topPid ? `<strong>${esc(playerName(topPid))}</strong><span class="why">${esc(posOf(topPid) || '')} · ${pctStr(top)} of starter points${top >= 0.2 ? ' · <b class="warn">one-man show</b>' : ''}</span>` : '—'}</td></tr>`;
  }).join('');
  const wr = (league.WR || 0) / leagueTotal, rb = (league.RB || 0) / leagueTotal;
  return `<section class="panel lab-section" id="lab-positions">
    <div class="panel-head"><div><p class="kicker">Where the points come from</p><h2>Scoring by position</h2></div>${shareButton('lab-positions')}
      <div class="legend">${order.map(p => `<span><i class="pos-${p.toLowerCase()}"></i>${p}</span>`).join('')}</div></div>
    <p class="panel-note lab-note">Share of each team's starting-lineup points by position. Across the league, receivers produced ${pctStr(wr)} of starter points and running backs ${pctStr(rb)}. A team whose top player supplies 20% or more is flagged as a one-man show.</p>
    <div class="table-wrap"><table class="data-table lab-table"><thead><tr><th>Team</th><th>Mix</th>${POS.map(p => `<th class="num">${p}</th>`).join('')}<th>Top player</th></tr></thead>
    <tbody><tr class="league-row"><td><strong>League average</strong></td><td class="stack-cell">${bar(league, leagueTotal)}</td>${POS.map(p => `<td class="num">${pctStr((league[p] || 0) / leagueTotal)}</td>`).join('')}<td></td></tr>${rows}</tbody></table></div>
  </section>`;
}

function consistencySection(M) {
  const lo = Math.floor(Math.min(...M.teams.map(t => t.floor)) / 10) * 10;
  const hi = Math.ceil(Math.max(...M.teams.map(t => t.ceiling)) / 10) * 10;
  const x = v => ((v - lo) / Math.max(1, hi - lo)) * 100;
  const sds = M.teams.map(t => t.sd).sort((a, b) => a - b);
  const third = Math.floor(sds.length / 3);
  const steadyCut = sds[third - 1] ?? 0, swingCut = sds[sds.length - third] ?? Infinity;
  const ticks = Array.from({ length: 5 }, (_, i) => lo + ((hi - lo) * i) / 4);
  const rows = [...M.teams].sort((a, b) => b.avg - a.avg).map(t => {
    const type = t.sd <= steadyCut ? ['Steady', 'steady'] : t.sd >= swingCut ? ['Boom or bust', 'swing'] : ['Middle', ''];
    return `<tr title="${esc(team(t.r))}: avg ${fmt(t.avg)}, ±${fmt(t.sd)} typical swing, range ${fmt(t.floor)}–${fmt(t.ceiling)}">
      <td>${teamCell(t.r, null)}</td>
      <td class="range-cell"><div class="range">
        <span class="range-line" style="left:${x(t.floor)}%;width:${x(t.ceiling) - x(t.floor)}%"></span>
        <span class="range-box" style="left:${x(t.avg - t.sd)}%;width:${x(t.avg + t.sd) - x(t.avg - t.sd)}%"></span>
        <span class="range-dot" style="left:${x(t.avg)}%"></span></div></td>
      <td class="num strong">${fmt(t.avg)}</td><td class="num">±${fmt(t.sd)}</td><td class="num">${fmt(t.floor)}</td><td class="num">${fmt(t.ceiling)}</td>
      <td class="num">${t.boom}</td><td class="num">${t.bust}</td><td><span class="type ${type[1]}">${type[0]}</span></td></tr>`;
  }).join('');
  return `<section class="panel lab-section" id="lab-consistency">
    <div class="panel-head"><div><p class="kicker">Boom or bust</p><h2>Consistency</h2></div>${shareButton('lab-consistency')}
      <div class="legend"><span><i class="lg-line"></i>Floor to ceiling</span><span><i class="lg-box"></i>Typical week (avg ± 1 SD)</span><span><i class="lg-dot"></i>Average</span></div></div>
    <p class="panel-note lab-note">Two teams can average the same and be very different to play. Boom weeks are top-3 scores in the league that week; bust weeks are bottom-3. The steadiest third of the league is tagged Steady, the swingiest third Boom or bust.</p>
    <div class="table-wrap"><table class="data-table lab-table"><thead><tr><th>Team</th>
      <th class="range-cell"><div class="range-axis">${ticks.map(v => `<span style="left:${x(v)}%">${Math.round(v)}</span>`).join('')}</div></th>
      <th class="num">Avg</th><th class="num">Swing</th><th class="num">Floor</th><th class="num">Ceiling</th><th class="num">Boom</th><th class="num">Bust</th><th>Type</th></tr></thead>
    <tbody>${rows}</tbody></table></div>
  </section>`;
}

function h2hSection(M) {
  const order = standings().map(x => x.r);
  const between = (a, b) => M.games.filter(g => (g.a === a && g.b === b) || (g.a === b && g.b === a)).map(g => {
    const mine = g.a === a ? g.pa : g.pb, theirs = g.a === a ? g.pb : g.pa;
    return { week: g.week, mine, theirs };
  });
  const cell = (r, o) => {
    if (r === o) return '<td class="h2h-self"></td>';
    const gs = between(r.roster_id, o.roster_id);
    if (!gs.length) return '<td class="h2h-none">·</td>';
    const w = gs.filter(g => g.mine > g.theirs).length, l = gs.filter(g => g.mine < g.theirs).length;
    const cls = w > l ? 'win' : l > w ? 'loss' : 'split';
    const label = gs.length === 1 ? (w ? 'W' : l ? 'L' : 'T') : `${w}-${l}`;
    const tip = gs.map(g => `Wk ${g.week}: ${fmt(g.mine)}–${fmt(g.theirs)}`).join(' · ');
    return `<td class="h2h-${cls}" title="${esc(team(r))} vs ${esc(team(o))} — ${tip}">${label}</td>`;
  };
  const margin = g => Math.abs(g.pa - g.pb);
  const sorted = [...M.games].sort((a, b) => margin(b) - margin(a));
  const blow = sorted[0], close = sorted.at(-1), shoot = [...M.games].sort((a, b) => (b.pa + b.pb) - (a.pa + a.pb))[0];
  const gameLine = g => {
    const [wId, lId, ws, ls] = g.pa >= g.pb ? [g.a, g.b, g.pa, g.pb] : [g.b, g.a, g.pb, g.pa];
    return `${esc(team(rosterById(wId)))} ${fmt(ws)}, ${esc(team(rosterById(lId)))} ${fmt(ls)} · Wk ${g.week}`;
  };
  const rematches = new Set();
  M.games.forEach(g => { const k = [g.a, g.b].sort().join('-'); if (between(g.a, g.b).length > 1) rematches.add(k); });
  return `<section class="panel lab-section" id="lab-h2h">
    <div class="panel-head"><div><p class="kicker">Rivalries</p><h2>Head-to-head</h2></div>${shareButton('lab-h2h')}
      <div class="legend"><span><i class="lg-win"></i>Row team won</span><span><i class="lg-loss"></i>Row team lost</span><span><i class="lg-split"></i>Split</span></div></div>
    ${M.games.length ? `<div class="trend-grid lab-cards">
      <div class="trend-card"><span>Biggest blowout</span><strong>${fmt(margin(blow))} pts</strong><small>${gameLine(blow)}</small></div>
      <div class="trend-card"><span>Closest game</span><strong>${fmt(margin(close), 2)} pts</strong><small>${gameLine(close)}</small></div>
      <div class="trend-card"><span>Highest-scoring game</span><strong>${fmt(shoot.pa + shoot.pb)} pts</strong><small>${gameLine(shoot)}</small></div>
    </div>` : ''}
    <div class="table-wrap"><table class="h2h"><thead><tr><th class="h2h-corner">Row vs column</th>${order.map(o => `<th title="${esc(team(o))}">${avatar(o)}</th>`).join('')}</tr></thead>
    <tbody>${order.map(r => `<tr><th>${teamCell(r, null)}</th>${order.map(o => cell(r, o)).join('')}</tr>`).join('')}</tbody></table></div>
    <p class="panel-foot">Read across a row for that team's results against each opponent. Hover a cell for the scores. ${rematches.size} pairs met twice this regular season. This grid becomes a full rivalry history as seasons are added.</p>
  </section>`;
}

function tradeModel() {
  const played = weeksPlayed();
  const trades = (S.transactions || []).filter(t => t.type === 'trade' && t.status === 'complete')
    .sort((a, b) => (b.status_updated || b.created || 0) - (a.status_updated || a.created || 0));
  return trades.map(t => {
    const sides = (t.roster_ids || []).map(id => {
      const players = Object.entries(t.adds || {}).filter(([, rid]) => rid === id).map(([pid]) => {
        let pts = 0, starts = 0;
        played.filter(w => w.week >= (t.leg || 1)).forEach(w => {
          const m = w.data.find(x => x.roster_id === id);
          const i = (m?.starters || []).indexOf(pid);
          if (i >= 0) { pts += Number(m.starters_points?.[i] || 0); starts++; }
        });
        return { pid, pts, starts };
      });
      const picks = (t.draft_picks || []).filter(p => p.owner_id === id);
      const faab = (t.waiver_budget || []).filter(x => x.receiver === id).reduce((s, x) => s + Number(x.amount || 0), 0);
      return { id, r: rosterById(id), players, picks, faab, pts: players.reduce((s, p) => s + p.pts, 0) };
    });
    return { t, sides };
  });
}

const TRADE_PAGE = 8;

function tradeSection() {
  const trades = tradeModel();
  const head = `<div class="panel-head"><div><p class="kicker">Deal ledger</p><h2>Trade tracker</h2></div>${shareButton('lab-trades')}</div>`;
  if (!trades.length) return `<section class="panel lab-section" id="lab-trades">${head}<div class="empty-state">No completed trades found yet.</div></section>`;
  const pickName = p => {
    const orig = rosterById(p.roster_id);
    return `${p.season} Round ${p.round}${p.roster_id !== p.owner_id ? ` <em>(${esc(team(orig))})</em>` : ''}`;
  };
  const cards = trades.map(({ t, sides }, idx) => {
    const when = new Date(t.status_updated || t.created || 0);
    const hasPlayers = sides.some(s => s.players.length);
    const ranked = [...sides].sort((a, b) => b.pts - a.pts);
    const lead = ranked[0], gap = ranked[0].pts - (ranked[1]?.pts || 0);
    const pending = sides.some(s => s.picks.length);
    const verdict = !hasPlayers ? 'Picks only. Judged at the draft.'
      : gap < 5 ? 'Dead even so far.'
      : `${esc(team(lead.r))} leads by ${fmt(gap)} pts${pending ? ', with picks still to be drafted' : ''}.`;
    return `<article class="trade" data-teams="${sides.map(s => s.id).join(' ')}" ${idx >= TRADE_PAGE ? 'hidden' : ''}>
      <header><span>Week ${t.leg || '—'} · ${when.getTime() ? when.toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric' }) : ''}</span><strong>${verdict}</strong></header>
      <div class="trade-sides">${sides.map(s => `<div class="trade-side ${hasPlayers && s === lead && gap >= 5 ? 'lead' : ''}">
        <div class="trade-team">${teamCell(s.r, null)}<b>${hasPlayers ? s.players.length ? `${fmt(s.pts)} pts` : '<span class="muted">Picks only</span>' : ''}</b></div>
        <p class="kicker">Received</p>
        <ul>${s.players.map(p => `<li><span>${esc(playerName(p.pid))} <em>${esc(posOf(p.pid) || '')}</em></span><b>${fmt(p.pts)}<small>${p.starts} start${p.starts === 1 ? '' : 's'}</small></b></li>`).join('')}
        ${s.picks.map(p => `<li><span>${pickName(p)}</span><b class="pick-tag">Pick</b></li>`).join('')}
        ${s.faab ? `<li><span>$${s.faab} FAAB</span><b class="pick-tag">Budget</b></li>` : ''}
        ${!s.players.length && !s.picks.length && !s.faab ? '<li><span class="muted">Nothing</span></li>' : ''}</ul>
      </div>`).join('')}</div>
    </article>`;
  }).join('');
  const counts = new Map();
  trades.forEach(({ sides }) => sides.forEach(s => counts.set(s.id, (counts.get(s.id) || 0) + 1)));
  const [busyId, busyN] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  return `<section class="panel lab-section" id="lab-trades">${head}
    <p class="panel-note lab-note">Value is starter points: what each player scored in the lineup of the team that received him, from the trade week on. Bench points don't count. Draft picks are listed but not scored until they are used. ${trades.length} trade${trades.length === 1 ? '' : 's'} so far${busyN > 1 ? `; ${esc(team(rosterById(busyId)))} has made the most (${busyN})` : ''}.</p>
    <div class="trade-filter"><label>Team <select id="trade-team" class="control"><option value="">All teams</option>${[...S.rosters].sort((a, b) => team(a).localeCompare(team(b))).map(r => `<option value="${r.roster_id}">${esc(team(r))} (${counts.get(r.roster_id) || 0})</option>`).join('')}</select></label></div>
    <div class="trade-list">${cards}</div>
    ${trades.length > TRADE_PAGE ? `<button class="text-button trade-more" id="trade-more">Show all ${trades.length} trades</button>` : ''}</section>`;
}

// ---- Share as image ------------------------------------------------------------------
// Renders a section at desktop width (so phones get the full table) and hands the PNG to the
// phone's share sheet, or downloads it on desktop.

const shareButton = id => `<button class="share-button" data-share="${id}" title="Save or share this section as an image">Share ↗</button>`;
let h2cPromise;
const loadH2C = () => h2cPromise || (h2cPromise = new Promise((resolve, reject) => {
  const s = document.createElement('script');
  s.src = 'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js';
  s.onload = () => resolve(window.html2canvas);
  s.onerror = () => { h2cPromise = null; reject(Error('Could not load the image tool. Check your connection.')); };
  document.head.appendChild(s);
}));

async function shareSection(id, btn) {
  const el = document.getElementById(id);
  if (!el) return;
  const label = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Preparing…';
  try {
    const h2c = await loadH2C();
    const title = el.querySelector('h2')?.textContent || 'Data Lab';
    const weeks = weeksPlayed().filter(w => w.week <= season().regWeeks).length;
    const canvas = await h2c(el, {
      backgroundColor: '#0d1b15', scale: 2, logging: false, useCORS: true,
      windowWidth: 1240, windowHeight: 1600, scrollX: 0, scrollY: -window.scrollY,
      onclone: doc => {
        const c = doc.getElementById(id);
        c.classList.add('share-shot');
        c.insertAdjacentHTML('afterbegin', `<div class="share-brand"><b>THE COMBINE</b><span>Data Lab · ${S.league.season || ''} · through Week ${weeks}</span></div>`);
        c.insertAdjacentHTML('beforeend', '<div class="share-foot">the-combine.ca</div>');
      },
    });
    const blob = await new Promise(r => canvas.toBlob(r, 'image/png'));
    const file = new File([blob], `combine-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`, { type: 'image/png' });
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: `The Combine: ${title}` });
    } else {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = file.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      toast('Image saved to your downloads.');
    }
  } catch (e) {
    if (e?.name !== 'AbortError') toast(e?.message || 'Could not create the image.');
  } finally {
    btn.disabled = false;
    btn.textContent = label;
  }
}

// ---- Page -----------------------------------------------------------------------

const SECTIONS = [['lab-perfect', 'Manager perfection'], ['lab-positions', 'Positions'], ['lab-consistency', 'Boom / bust'], ['lab-h2h', 'Head-to-head'], ['lab-trades', 'Trades']];

export function renderAnalytics() {
  const out = $('#analytics-output'), sum = $('#analytics-summary');
  const M = buildModel();
  if (!M.weeks.length) {
    sum.innerHTML = '';
    out.innerHTML = '<div class="panel"><div class="empty-state">The Data Lab fills in once games are played.</div></div>';
    return;
  }
  const by = (f, dir = 1) => [...M.teams].sort((a, b) => dir * (f(b) - f(a)))[0];
  const lucky = by(t => t.luck), unlucky = by(t => t.luck, -1), steady = by(t => t.sd, -1), perfect = by(t => t.pmPct);
  sum.innerHTML = `
    <div class="stat-card"><span>Luckiest</span><strong>${esc(team(lucky.r))}</strong><small>${signed(lucky.luck)} wins vs no-luck record</small></div>
    <div class="stat-card"><span>Unluckiest</span><strong>${esc(team(unlucky.r))}</strong><small>${signed(unlucky.luck)} wins vs no-luck record</small></div>
    <div class="stat-card"><span>Best roster, perfectly managed</span><strong>${esc(team(perfect.r))}</strong><small>${pctStr(perfect.pmPct)} perfect-manager win rate</small></div>
    <div class="stat-card"><span>Most consistent</span><strong>${esc(team(steady.r))}</strong><small>±${fmt(steady.sd)} pts typical swing</small></div>`;
  out.innerHTML = `<nav class="lab-nav" aria-label="Data Lab sections">${SECTIONS.map(([id, l]) => `<button data-lab="${id}">${l}</button>`).join('')}</nav>
    ${perfectSection(M)}${positionSection(M)}${consistencySection(M)}${h2hSection(M)}${tradeSection()}`;
  out.onclick = e => {
    const jump = e.target.closest('[data-lab]');
    if (jump) { document.getElementById(jump.dataset.lab)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
    const sort = e.target.closest('[data-sort]');
    if (sort) {
      perfectSort = sort.dataset.sort;
      $('#perfect-body').innerHTML = perfectRows(M);
      sort.parentElement.querySelectorAll('button').forEach(b => b.classList.toggle('active', b === sort));
    }
    if (e.target.id === 'trade-more') filterTrades(true);
    const share = e.target.closest('[data-share]');
    if (share) shareSection(share.dataset.share, share);
  };
  const sel = $('#trade-team');
  if (sel) sel.onchange = () => filterTrades(false);
}

// A team filter shows all of that team's trades; with no filter only the latest page shows until expanded.
function filterTrades(expand) {
  const id = $('#trade-team').value, more = $('#trade-more');
  const all = expand || !!id || (more && more.hidden);
  let n = 0;
  document.querySelectorAll('#lab-trades .trade').forEach(a => {
    const match = !id || a.dataset.teams.split(' ').includes(id);
    a.hidden = !match || (!all && n >= TRADE_PAGE);
    if (match) n++;
  });
  if (more) more.hidden = all;
}

