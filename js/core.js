export const CFG = {
  leagueId: '1315912688991227904',
  api: 'https://api.sleeper.app/v1',
  repo: 'rkunka31/the-Combine',
  waiverDay: 3,
  waiverHour: 9,
};

export const S = {
  league: {}, state: {}, users: [], rosters: [], players: {},
  drafts: [], startupPicks: [], tradedPicks: [], matchups: [], transactions: [], bracket: null,
  userMap: new Map(), rosterMap: new Map(), ledger: null,
};

export const $ = s => document.querySelector(s);
export const $$ = s => [...document.querySelectorAll(s)];
export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const fmt = (v, d = 1) => Number(v || 0).toFixed(d);
export const money = v => `$${Number(v || 0).toLocaleString('en-CA', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
export const ordinal = n => `${n}${['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th'}`;
export const initials = s => (s || '?').split(/\s+/).map(x => x[0]).join('').slice(0, 2).toUpperCase();
export const pickLabel = (round, slot) => `${round}.${String(slot).padStart(2, '0')}`;

export async function get(path) {
  const r = await fetch(CFG.api + path, { cache: 'no-store' });
  if (!r.ok) throw Error(`${r.status} ${path}`);
  return r.json();
}

export const team = r => {
  const u = S.userMap.get(r?.owner_id);
  return u?.metadata?.team_name || u?.display_name || `Team ${r?.roster_id ?? ''}`;
};
export const owner = r => S.userMap.get(r?.owner_id)?.display_name || 'Vacant';
export const rosterById = id => S.rosterMap.get(Number(id));
export const teamById = id => team(rosterById(id));

const dec = (a, b) => (a || 0) + (b || 0) / 100;
export const pf = r => dec(r?.settings?.fpts, r?.settings?.fpts_decimal);
export const pa = r => dec(r?.settings?.fpts_against, r?.settings?.fpts_against_decimal);
export const maxpf = r => dec(r?.settings?.ppts, r?.settings?.ppts_decimal);
export const wins = r => r?.settings?.wins || 0;
export const losses = r => r?.settings?.losses || 0;
export const ties = r => r?.settings?.ties || 0;
export const record = r => `${wins(r)}-${losses(r)}${ties(r) ? `-${ties(r)}` : ''}`;

export const avatar = r => `<span class="avatar">${esc(initials(team(r)))}</span>`;
export const teamCell = (r, sub = owner(r)) =>
  `<span class="team-cell">${avatar(r)}<span><strong>${esc(team(r))}</strong>${sub ? `<small>${esc(sub)}</small>` : ''}</span></span>`;

export function toast(msg) {
  const e = $('#toast');
  if (!e) return;
  e.textContent = msg;
  e.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => e.classList.remove('show'), 3200);
}

export function setStatus(type, text) {
  const e = $('#live-status');
  if (!e) return;
  e.className = `live-status ${type || ''}`;
  e.querySelector('span').textContent = text;
}

export function nextWaiverDeadline(now = new Date()) {
  const d = new Date(now);
  let add = (CFG.waiverDay - d.getDay() + 7) % 7;
  if (add === 0 && now.getHours() >= CFG.waiverHour) add = 7;
  d.setDate(d.getDate() + add);
  d.setHours(CFG.waiverHour, 0, 0, 0);
  return d;
}

// ---- Season model ---------------------------------------------------------

export function season() {
  const st = S.league.settings || {};
  const playoffTeams = st.playoff_teams || 6;
  const playoffStart = st.playoff_week_start || 15;
  const regWeeks = playoffStart - 1;
  const bracketSize = 2 ** Math.ceil(Math.log2(playoffTeams));
  const week = Number(S.state.week || 0);
  const lastScored = Number(st.last_scored_leg || 0);
  const complete = S.league.status === 'complete';
  const regDone = complete || lastScored >= regWeeks || week > regWeeks || S.state.season_type === 'post';
  const phase = complete ? 'complete' : regDone ? 'playoffs' : S.state.season_type === 'regular' && week > 0 ? 'regular' : 'offseason';
  return { playoffTeams, playoffStart, regWeeks, byes: bracketSize - playoffTeams, week, lastScored, regDone, phase, year: Number(S.league.season || 2026) };
}

export function standings() {
  const { playoffTeams, byes } = season();
  const rows = [...S.rosters].sort((a, b) => wins(b) - wins(a) || ties(b) - ties(a) || pf(b) - pf(a));
  const inBracket = bracketTeams();
  return rows.map((r, i) => {
    const seed = i + 1;
    let status = seed <= byes ? 'bye' : seed <= playoffTeams ? 'playoff' : 'out';
    if (inBracket) status = !inBracket.all.has(r.roster_id) ? 'out' : inBracket.byes.has(r.roster_id) ? 'bye' : 'playoff';
    return { r, seed, status };
  });
}

function bracketTeams() {
  const b = S.bracket;
  if (!Array.isArray(b) || !b.length) return null;
  const all = new Set(), r1 = new Set();
  b.forEach(m => [m.t1, m.t2].forEach(t => { if (typeof t === 'number') { all.add(t); if (m.r === 1) r1.add(t); } }));
  if (!all.size) return null;
  return { all, byes: new Set([...all].filter(t => !r1.has(t))) };
}

// Final placement 1-6 when decided, plus the round a team was knocked out of the title path.
export function playoffResults() {
  const b = Array.isArray(S.bracket) ? S.bracket : [];
  const place = new Map(), outIn = new Map();
  b.forEach(m => {
    if (m.w == null) return;
    if (m.p) {
      place.set(m.w, m.p);
      if (m.l != null) place.set(m.l, m.p + 1);
    } else if (m.l != null) {
      outIn.set(m.l, m.r);
    }
  });
  return { place, outIn, started: b.some(m => m.w != null) };
}

export function weeksPlayed() {
  return S.matchups.filter(w => w.data.some(m => Number(m.points) > 0));
}

// ---- Loading ----------------------------------------------------------------

export async function loadMatchups() {
  const week = Math.max(1, Number(S.state.week || 1), Number(S.league.settings?.last_scored_leg || 0));
  const ms = await Promise.allSettled(Array.from({ length: week }, (_, i) =>
    get(`/league/${CFG.leagueId}/matchups/${i + 1}`).then(data => ({ week: i + 1, data }))));
  S.matchups = ms.filter(x => x.status === 'fulfilled' && Array.isArray(x.value.data)).map(x => x.value);
}

export async function loadTransactions() {
  const week = Math.max(1, Number(S.state.week || 1), Number(S.league.settings?.last_scored_leg || 0));
  const ts = await Promise.allSettled(Array.from({ length: Math.min(week, 18) }, (_, i) => get(`/league/${CFG.leagueId}/transactions/${i + 1}`)));
  S.transactions = ts.filter(x => x.status === 'fulfilled' && Array.isArray(x.value)).flatMap(x => x.value);
}

export async function loadBracket() {
  try { S.bracket = await get(`/league/${CFG.leagueId}/winners_bracket`); } catch { S.bracket = null; }
}

export async function loadLedger() {
  try {
    const r = await fetch(`data/ledger.json?v=${Date.now()}`, { cache: 'no-store' });
    S.ledger = r.ok ? await r.json() : null;
  } catch { S.ledger = null; }
}

export async function loadAll() {
  const L = CFG.leagueId;
  const [league, state, users, rosters] = await Promise.all([get(`/league/${L}`), get('/state/nfl'), get(`/league/${L}/users`), get(`/league/${L}/rosters`)]);
  Object.assign(S, { league, state, users, rosters });
  S.userMap = new Map(users.map(u => [u.user_id, u]));
  S.rosterMap = new Map(rosters.map(r => [r.roster_id, r]));
  const [players, drafts, traded] = await Promise.allSettled([get('/players/nfl'), get(`/league/${L}/drafts`), get(`/league/${L}/traded_picks`)]);
  S.players = players.status === 'fulfilled' ? players.value : {};
  S.drafts = drafts.status === 'fulfilled' ? drafts.value : [];
  S.tradedPicks = traded.status === 'fulfilled' ? traded.value : [];
  const startup = S.drafts.find(d => String(d.season) === '2026');
  await Promise.allSettled([
    loadMatchups(), loadBracket(), loadLedger(), loadTransactions(),
    startup ? get(`/draft/${startup.draft_id}/picks`).then(p => { S.startupPicks = p; }) : null,
  ]);
}
