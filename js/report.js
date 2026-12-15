import { S, $, esc, fmt, team, record, rosterById, nextWaiverDeadline, weeksPlayed, standings, season } from './core.js';

const INACTIVE_TAGS = ['out', 'ir', 'pup', 'doubtful', 'nfi', 'sus'];

function pairUp(data) {
  const g = new Map();
  (data || []).forEach(m => {
    if (m.matchup_id == null) return;
    if (!g.has(m.matchup_id)) g.set(m.matchup_id, []);
    g.get(m.matchup_id).push(m);
  });
  return [...g.values()].filter(x => x.length === 2);
}

function pname(x) {
  if (!x?.p || (!x.p.full_name && !x.p.last_name)) return 'a player nobody can name';
  const full = x.p.full_name || `${x.p.first_name || ''} ${x.p.last_name || ''}`.trim();
  return `${full}${x.p.position ? ` (${x.p.position})` : ''}`;
}

function teamWeekBreakdown(m) {
  const pts = m.players_points || {};
  const starterIds = (m.starters || []).filter(id => id && id !== '0');
  const mk = id => ({ id, p: S.players[id] || {}, pts: Number(pts[id] || 0) });
  const starters = starterIds.map(mk);
  const bench = (m.players || []).filter(id => !starterIds.includes(id)).map(mk);
  const byPts = (list, dir) => list.length ? [...list].sort((a, b) => dir * (b.pts - a.pts))[0] : null;
  const bestStarter = byPts(starters, 1), worstStarter = byPts(starters, -1), bestBench = byPts(bench, 1);
  return {
    r: rosterById(m.roster_id), pts: Number(m.points || 0), starters, bench, bestStarter, worstStarter, bestBench,
    inactiveStarters: starters.filter(x => x.pts === 0 && INACTIVE_TAGS.includes(String(x.p.injury_status || '').toLowerCase())),
    benchRegret: bestBench && worstStarter && bestBench.pts > worstStarter.pts ? bestBench : null,
  };
}

function weeklyAwards(latest) {
  const data = latest.data || [];
  const breakdowns = data.map(teamWeekBreakdown);
  const byRoster = new Map(breakdowns.map(b => [b.r?.roster_id, b]));
  const entries = data.map(m => ({ r: rosterById(m.roster_id), pts: Number(m.points || 0) }));
  const top = [...entries].sort((a, b) => b.pts - a.pts)[0];
  const bottom = [...entries].sort((a, b) => a.pts - b.pts)[0];
  const pairs = pairUp(data).map(g => {
    const [A, B] = g.map(m => ({ r: rosterById(m.roster_id), pts: Number(m.points || 0) }));
    const [winner, loser] = A.pts >= B.pts ? [A, B] : [B, A];
    return { winner, loser, margin: Math.round((winner.pts - loser.pts) * 10) / 10 };
  });
  const sortBy = f => [...pairs].sort(f)[0] || null;
  return {
    top, bottom, pairs, breakdowns, byRoster,
    blowout: sortBy((a, b) => b.margin - a.margin),
    nailbiter: sortBy((a, b) => a.margin - b.margin),
    bestManager: pairs.length ? sortBy((a, b) => b.winner.pts - a.winner.pts).winner : top,
    worstManager: pairs.length ? sortBy((a, b) => a.winner.pts - b.winner.pts).winner : null,
  };
}

function statOfWeek(latest, a) {
  const wk = latest.week, bds = a.breakdowns || [], candidates = [];
  const posTotals = {};
  let total = 0;
  bds.forEach(b => b.starters.forEach(x => { if (!x.p.position) return; posTotals[x.p.position] = (posTotals[x.p.position] || 0) + x.pts; total += x.pts; }));
  if (total > 0) {
    const [pos, val] = Object.entries(posTotals).sort((x, y) => y[1] - x[1])[0];
    candidates.push(`${pos}s did the heavy lifting in Week ${wk}, accounting for ${Math.round(val / total * 100)}% of every point scored by a starting lineup across the entire league.`);
  }
  if (S.rosters.length && Object.keys(S.players).length) {
    const hurt = S.rosters.filter(r => (r.players || []).some(id => { const st = String(S.players[id]?.injury_status || '').toLowerCase(); return st && st !== 'healthy' && st !== 'na'; }));
    candidates.push(hurt.length
      ? `${hurt.length} of ${S.rosters.length} rosters are currently carrying at least one player with an injury designation, which is either bad luck or a very aggressive stash strategy.`
      : 'Not a single roster in the league currently has a player carrying an injury designation, which feels less like good injury luck and more like a data outage.');
  }
  if (bds.length) {
    const regret = bds.filter(b => b.benchRegret).length;
    candidates.push(regret
      ? `${regret} of ${bds.length} managers had a bench player outscore their worst starter this week, otherwise known as the group-chat apology tour.`
      : 'Every manager in the league started their best available lineup this week, a genuinely rare bout of league-wide competence.');
    const inactive = bds.reduce((s, b) => s + b.inactiveStarters.length, 0);
    candidates.push(inactive
      ? `${inactive} starting lineup spot${inactive === 1 ? ' was' : 's were'} filled league-wide by a player already ruled out before kickoff, an aggressive show of faith in game-time miracles.`
      : 'Not one manager started an already-ruled-out player this week, so someone is actually reading the injury report.');
  }
  const best = bds.map(b => b.bestStarter).filter(x => x?.pts > 0).sort((x, y) => y.pts - x.pts)[0];
  if (best && a.bottom && best.pts > a.bottom.pts) candidates.push(`${pname(best)} scored ${fmt(best.pts)} points by himself this week, more than ${team(a.bottom.r)}'s entire roster managed combined.`);
  return candidates.length ? candidates[wk % candidates.length] : `Week ${wk} produced a whole lot of nothing quotable. Even the spreadsheet is bored.`;
}

function reportCopy(latest, a) {
  const wk = latest.week, t = x => team(x?.r), p = x => fmt(x?.pts), bd = x => x?.r ? a.byRoster.get(x.r.roster_id) : null;
  const topWon = a.bestManager && a.top && a.bestManager.r === a.top.r, topBd = bd(a.top), bottomBd = bd(a.bottom);
  let s = `${t(a.top)} dropped a league-best ${p(a.top)} points in Week ${wk}`;
  if (topBd?.bestStarter?.pts > 0) s += `, carried by ${pname(topBd.bestStarter)}'s ${fmt(topBd.bestStarter.pts)}-point outing`;
  s += topWon ? ', and backed it up with a win to grab Manager of the Week honors.' : ', which is nice, but the scoreboard does not hand out style points for a loss.';
  s += ` ${t(a.bottom)} brought up the rear with ${p(a.bottom)} points`;
  if (bottomBd?.inactiveStarters.length) { const ia = bottomBd.inactiveStarters[0]; s += `, a total made easier by starting ${pname(ia)}, who was already ruled ${ia.p.injury_status} before kickoff`; }
  else if (bottomBd?.worstStarter) s += `, with ${pname(bottomBd.worstStarter)} contributing a quiet ${fmt(bottomBd.worstStarter.pts)}`;
  s += ', a lineup that needs a stern talking-to.';
  if (a.blowout) {
    const l = bd(a.blowout.loser);
    s += ` ${t(a.blowout.winner)} turned the week into a public execution, burying ${t(a.blowout.loser)} by ${fmt(a.blowout.margin)} points`;
    if (l?.benchRegret && l.worstStarter) s += `, while ${pname(l.benchRegret)} sat on the bench outscoring starter ${pname(l.worstStarter)} by ${fmt(l.benchRegret.pts - l.worstStarter.pts)} points, a decision the group chat will not let go`;
    s += '.';
  }
  if (a.nailbiter && a.nailbiter !== a.blowout) {
    const w = bd(a.nailbiter.winner);
    s += ` On the other end, ${t(a.nailbiter.winner)} needed every last decimal to slip past ${t(a.nailbiter.loser)} by just ${fmt(a.nailbiter.margin)}`;
    if (w?.bestStarter?.pts > 0) s += `, thanks in no small part to ${pname(w.bestStarter)}`;
    s += '.';
  }
  if (a.worstManager && a.pairs.length > 1 && a.worstManager.r !== a.bestManager.r) {
    const w = bd(a.worstManager);
    s += ` And in the "a win is a win" department, ${t(a.worstManager)} is in the standings with a win despite scoring just ${p(a.worstManager)}`;
    if (w?.bestStarter?.pts > 0) s += `, propped up almost entirely by ${pname(w.bestStarter)}`;
    s += ', proof that some weeks the schedule maker is the real MVP.';
  }
  const deadline = nextWaiverDeadline().toLocaleDateString('en-CA', { weekday: 'long', month: 'long', day: 'numeric' });
  return {
    heading: `Week ${wk} recap`, body: s, stat: statOfWeek(latest, a),
    waiver: `Waivers process ${deadline} at 9:00 AM sharp, so get your claims in before then or watch someone else grab the guy you have been quietly stalking on the wire.`,
    headline: `${t(a.top)} led Week ${wk} with ${p(a.top)} points${topBd?.bestStarter?.pts > 0 ? `, powered by ${pname(topBd.bestStarter)}` : ''}.`,
  };
}

export function latestRecap() {
  const latest = weeksPlayed().at(-1);
  return latest ? reportCopy(latest, weeklyAwards(latest)) : null;
}

function signals() {
  const top = standings()[0]?.r;
  const played = weeksPlayed();
  const sea = season();
  const set = (id, v) => { const e = $(id); if (e) e.textContent = v; };
  set('#signal-standings', top ? `${team(top)} (${record(top)})` : '—');
  set('#signal-weekly', played.length ? `Week ${played.at(-1).week} posted` : 'Preseason');
  set('#signal-analytics', played.length ? `${played.length} weeks of scoring` : 'Pending');
  set('#signal-draft', `${sea.year + 1} order ${sea.regDone ? 'set' : 'projected'}`);
  set('#signal-ledger', S.ledger ? `${S.ledger.entries?.length || 0} entries` : 'Unavailable');
}

export function renderReport() {
  const el = $('#report-copy');
  const copy = latestRecap();
  el.classList.remove('loading-block');
  el.innerHTML = copy
    ? `<h2>${esc(copy.heading)}</h2><p>${esc(copy.body)}</p><h2>Stat of the Week</h2><p>${esc(copy.stat)}</p><p class="callout"><strong>Waiver reminder:</strong> ${esc(copy.waiver)}</p>`
    : '<h2>Offseason</h2><p>Weekly recaps return once games are scored. The rookie draft board and future picks live on the Draft tab.</p>';
  $('#report-date').textContent = new Date().toLocaleDateString('en-CA', { year: 'numeric', month: 'long', day: 'numeric' });
  signals();
}
