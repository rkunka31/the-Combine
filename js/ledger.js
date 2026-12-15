import { S, CFG, $, $$, esc, money, team, rosterById, season, standings, playoffResults, teamCell, toast } from './core.js';

const TOKEN_KEY = 'combine:gh-token';
const FILE = 'data/ledger.json';
const API = `https://api.github.com/repos/${CFG.repo}`;
let filter = 'all';

const getToken = () => { try { return localStorage.getItem(TOKEN_KEY) || ''; } catch { return ''; } };
const setToken = v => { try { v ? localStorage.setItem(TOKEN_KEY, v) : localStorage.removeItem(TOKEN_KEY); } catch {} };
const ghHeaders = () => ({ Authorization: `Bearer ${getToken()}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' });
const b64decode = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\n/g, '')), c => c.charCodeAt(0)));
const b64encode = s => btoa(Array.from(new TextEncoder().encode(s), b => String.fromCharCode(b)).join(''));

const ledger = () => S.ledger || { annualFee: 50, payoutSplit: [], entries: [] };
const entries = () => ledger().entries || [];
const fee = () => Number(ledger().annualFee || 50);
const teamName = id => rosterById(id) ? team(rosterById(id)) : `Team ${id}`;

function credited(rosterId, year) {
  return entries().filter(e => e.type === 'in' && Number(e.rosterId) === rosterId && (e.seasons || []).includes(year))
    .reduce((s, e) => s + Number(e.amount) / e.seasons.length, 0);
}

// Charter 2.3: trading a pick from an unpaid future season makes that season's fee due.
function tradeObligations() {
  const owes = new Map();
  const add = (id, year) => { if (id == null) return; const k = Number(id); if (!owes.has(k)) owes.set(k, new Set()); owes.get(k).add(Number(year)); };
  S.tradedPicks.forEach(p => {
    if (Number(p.owner_id) !== Number(p.roster_id)) add(p.roster_id, p.season);
    if (p.previous_owner_id != null && Number(p.previous_owner_id) !== Number(p.owner_id)) add(p.previous_owner_id, p.season);
  });
  return owes;
}

function dueYears() {
  const sea = season();
  const ys = new Set([sea.year, sea.year + 1]);
  entries().forEach(e => (e.seasons || []).forEach(y => ys.add(Number(y))));
  tradeObligations().forEach(set => set.forEach(y => ys.add(y)));
  return [...ys].filter(y => y >= 2026).sort().slice(0, 5);
}

function awards() {
  const sea = season();
  const pool = fee() * (S.rosters.length || 14);
  const { place } = playoffResults();
  const byPlace = n => [...place].find(([, p]) => p === n)?.[0];
  const rsWinner = sea.regDone ? standings()[0]?.r.roster_id : null;
  const who = { 'Champion': byPlace(1), 'Runner-up': byPlace(2), 'Third place': byPlace(3), 'Regular-season winner': rsWinner };
  return (ledger().payoutSplit || []).map(([name, share]) => {
    const paid = entries().find(e => e.type === 'out' && e.award === name && (e.seasons || []).includes(sea.year));
    const recipient = paid ? Number(paid.rosterId) : who[name] ?? null;
    return { name, share, amount: Math.round(pool * share * 100) / 100, recipient, paid };
  });
}

function summaryHTML() {
  const inn = entries().filter(e => e.type === 'in').reduce((s, e) => s + Number(e.amount), 0);
  const out = entries().filter(e => e.type === 'out').reduce((s, e) => s + Number(e.amount), 0);
  const sea = season();
  return `<div class="stat-card"><span>Collected</span><strong>${money(inn)}</strong><small>All seasons</small></div>
    <div class="stat-card"><span>Paid out</span><strong>${money(out)}</strong><small>${entries().filter(e => e.type === 'out').length} payouts</small></div>
    <div class="stat-card"><span>Held by league</span><strong>${money(inn - out)}</strong><small>Collected minus payouts</small></div>
    <div class="stat-card"><span>${sea.year} prize pool</span><strong>${money(fee() * S.rosters.length)}</strong><small>${S.rosters.length} × ${money(fee())}</small></div>`;
}

function poolHTML() {
  const sea = season();
  return `<div class="panel"><div class="panel-head"><div><p class="kicker">${sea.year} PAYOUTS</p><h2>Prize pool</h2></div></div>
    <div class="table-wrap"><table class="data-table"><thead><tr><th>Prize</th><th class="num">Share</th><th class="num">Amount</th><th>Recipient</th><th>Status</th></tr></thead><tbody>
    ${awards().map(a => `<tr><td><strong>${esc(a.name)}</strong></td><td class="num">${Math.round(a.share * 100)}%</td><td class="num">${money(a.amount)}</td>
      <td>${a.recipient != null ? teamCell(rosterById(a.recipient), '') : '<span class="muted">To be decided</span>'}</td>
      <td>${a.paid ? `<span class="status champ">Paid ${esc(a.paid.date || '')}</span>` : a.recipient != null ? '<span class="status due">Owed</span>' : '<span class="status out">Pending</span>'}</td></tr>`).join('')}
    </tbody></table></div></div>`;
}

function duesHTML() {
  const years = dueYears();
  const owes = tradeObligations();
  const sea = season();
  const rows = standings().map(({ r }) => {
    const id = r.roster_id;
    const paidIn = entries().filter(e => e.type === 'in' && Number(e.rosterId) === id).reduce((s, e) => s + Number(e.amount), 0);
    const paidOut = entries().filter(e => e.type === 'out' && Number(e.rosterId) === id).reduce((s, e) => s + Number(e.amount), 0);
    let owing = 0;
    const cells = years.map(y => {
      const c = credited(id, y);
      const required = y <= sea.year + 1 || owes.get(id)?.has(y);
      if (c >= fee()) return '<td><span class="status champ">Paid</span></td>';
      if (required) {
        owing += fee() - c;
        const why = y > sea.year + 1 ? `Traded a ${y} pick` : 'Season fee';
        return `<td><span class="status due" title="${why}">${c ? `${money(fee() - c)} left` : 'Owes'}</span>${y > sea.year + 1 ? `<small class="why">${y} pick traded</small>` : ''}</td>`;
      }
      return '<td><span class="muted">Not due</span></td>';
    }).join('');
    return `<tr><td>${teamCell(r)}</td>${cells}<td class="num">${money(paidIn)}</td><td class="num">${money(paidOut)}</td><td class="num ${owing ? 'neg' : ''}">${owing ? money(owing) : '—'}</td></tr>`;
  });
  return `<div class="panel"><div class="panel-head"><div><p class="kicker">DUES BY TEAM</p><h2>Who has paid</h2></div>
    <p class="panel-note">Annual fee ${money(fee())}. Future seasons become due when a team trades a pick from that season (charter 2.3).</p></div>
    <div class="table-wrap"><table class="data-table"><thead><tr><th>Team</th>${years.map(y => `<th>${y}</th>`).join('')}<th class="num">Paid in</th><th class="num">Received</th><th class="num">Owing</th></tr></thead><tbody>${rows.join('')}</tbody></table></div></div>`;
}

function historyHTML() {
  const admin = !!getToken();
  const list = entries().filter(e => filter === 'all' || e.type === filter)
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || String(b.id).localeCompare(String(a.id)));
  return `<div class="panel"><div class="panel-head"><div><p class="kicker">LEDGER</p><h2>Transactions</h2></div>
    <div class="seg">${[['all', 'All'], ['in', 'Paid in'], ['out', 'Paid out']].map(([k, l]) => `<button data-ledger-filter="${k}" class="${filter === k ? 'active' : ''}">${l}</button>`).join('')}</div></div>
    <div class="table-wrap"><table class="data-table"><thead><tr><th>Date</th><th>Team</th><th>Type</th><th>Season</th><th class="num">Amount</th><th>Note</th>${admin ? '<th></th>' : ''}</tr></thead><tbody>
    ${list.map(e => `<tr><td>${esc(e.date || 'At startup')}</td><td>${esc(teamName(e.rosterId))}</td>
      <td><span class="status ${e.type === 'in' ? 'champ' : 'bye'}">${e.type === 'in' ? 'Paid in' : 'Paid out'}</span></td>
      <td>${esc((e.seasons || []).join(', '))}</td><td class="num ${e.type === 'out' ? 'neg' : ''}">${e.type === 'out' ? '−' : ''}${money(e.amount)}</td>
      <td>${esc([e.award, e.note].filter(Boolean).join(' · '))}</td>${admin ? `<td><button class="icon-button" data-ledger-delete="${esc(e.id)}" title="Delete entry">✕</button></td>` : ''}</tr>`).join('') || '<tr><td colspan="7" class="muted">No entries.</td></tr>'}
    </tbody></table></div></div>`;
}

function adminHTML() {
  const sea = season();
  if (!getToken()) {
    return `<details class="panel admin"><summary><div><p class="kicker">COMMISSIONER</p><h2>Record a payment</h2></div><span class="muted">Sign in to edit</span></summary>
      <div class="admin-body"><p>Entries are saved to <code>${FILE}</code> in the league's GitHub repository, so everyone sees the same ledger. Paste a GitHub fine-grained token with <strong>Contents: Read and write</strong> access to <code>${CFG.repo}</code> only. It stays in this browser.</p>
      <form id="ledger-signin" class="form-row"><input id="ledger-token" class="control" type="password" autocomplete="off" placeholder="github_pat_…" required><button class="primary-button">Sign in</button></form></div></details>`;
  }
  const years = [sea.year - 1, sea.year, sea.year + 1, sea.year + 2, sea.year + 3].filter(y => y >= 2026);
  return `<div class="panel admin"><div class="panel-head"><div><p class="kicker">COMMISSIONER</p><h2>Record a payment</h2></div><button class="text-button" id="ledger-signout">Sign out</button></div>
    <form id="ledger-form" class="admin-form">
      <label>Type<select id="lf-type" class="control"><option value="in">Payment received from team</option><option value="out">Payout sent to team</option></select></label>
      <label>Team<select id="lf-team" class="control">${[...S.rosters].sort((a, b) => team(a).localeCompare(team(b))).map(r => `<option value="${r.roster_id}">${esc(team(r))}</option>`).join('')}</select></label>
      <label>Amount (CAD)<input id="lf-amount" class="control" type="number" min="0" step="0.01" value="${fee()}" required></label>
      <label>Date<input id="lf-date" class="control" type="date" value="${new Date().toISOString().slice(0, 10)}" required></label>
      <fieldset><legend>Season(s)</legend>${years.map(y => `<label class="check"><input type="checkbox" name="lf-season" value="${y}" ${y === sea.year + 1 ? 'checked' : ''}>${y}</label>`).join('')}</fieldset>
      <label id="lf-award-wrap" hidden>Prize<select id="lf-award" class="control">${(ledger().payoutSplit || []).map(([n]) => `<option>${esc(n)}</option>`).join('')}<option value="">Other</option></select></label>
      <label class="wide">Note<input id="lf-note" class="control" maxlength="140" placeholder="e-Transfer, cash, etc."></label>
      <button class="primary-button" id="lf-submit">Save entry</button>
    </form></div>`;
}

async function commit(mutate, message) {
  const url = `${API}/contents/${FILE}`;
  const cur = await fetch(`${url}?ref=main&t=${Date.now()}`, { headers: ghHeaders(), cache: 'no-store' });
  if (!cur.ok) throw Error(cur.status === 401 ? 'Token rejected' : `Could not read ledger (${cur.status})`);
  const file = await cur.json();
  const data = JSON.parse(b64decode(file.content));
  mutate(data);
  const put = await fetch(url, { method: 'PUT', headers: ghHeaders(), body: JSON.stringify({ message, content: b64encode(JSON.stringify(data, null, 2) + '\n'), sha: file.sha, branch: 'main' }) });
  if (!put.ok) throw Error(put.status === 409 ? 'Ledger changed elsewhere, try again' : put.status === 403 || put.status === 404 ? 'Token lacks write access' : `Save failed (${put.status})`);
  S.ledger = data;
}

function bind() {
  $$('[data-ledger-filter]').forEach(b => b.onclick = () => { filter = b.dataset.ledgerFilter; renderLedger(); });
  const signin = $('#ledger-signin');
  if (signin) signin.onsubmit = async e => {
    e.preventDefault();
    setToken($('#ledger-token').value.trim());
    try {
      const r = await fetch(API, { headers: ghHeaders() });
      const repo = r.ok ? await r.json() : null;
      if (!repo?.permissions?.push) throw Error();
      toast('Signed in. Ledger editing enabled.');
    } catch {
      setToken('');
      toast('That token cannot write to the league repository.');
    }
    renderLedger();
  };
  const out = $('#ledger-signout');
  if (out) out.onclick = () => { setToken(''); renderLedger(); toast('Signed out.'); };
  const type = $('#lf-type');
  if (type) type.onchange = () => { $('#lf-award-wrap').hidden = type.value !== 'out'; };
  const form = $('#ledger-form');
  if (form) form.onsubmit = async e => {
    e.preventDefault();
    const seasons = $$('input[name="lf-season"]:checked').map(x => Number(x.value));
    if (!seasons.length) return toast('Pick at least one season.');
    const entry = {
      id: `e${Date.now()}`, date: $('#lf-date').value, type: $('#lf-type').value, rosterId: Number($('#lf-team').value),
      team: teamName(Number($('#lf-team').value)), seasons, amount: Number($('#lf-amount').value),
      ...(type.value === 'out' && $('#lf-award').value ? { award: $('#lf-award').value } : {}),
      ...($('#lf-note').value.trim() ? { note: $('#lf-note').value.trim() } : {}),
    };
    const btn = $('#lf-submit');
    btn.disabled = true; btn.textContent = 'Saving…';
    try {
      await commit(d => { d.entries = [...(d.entries || []), entry]; }, `Ledger: ${entry.type === 'in' ? 'payment from' : 'payout to'} ${entry.team} (${money(entry.amount)})`);
      toast('Saved. The public site refreshes within a minute or two.');
      renderLedger();
    } catch (err) { toast(err.message); btn.disabled = false; btn.textContent = 'Save entry'; }
  };
  $$('[data-ledger-delete]').forEach(b => b.onclick = async () => {
    const e = entries().find(x => x.id === b.dataset.ledgerDelete);
    if (!e || !confirm(`Delete ${e.type === 'in' ? 'payment from' : 'payout to'} ${teamName(e.rosterId)} for ${money(e.amount)}?`)) return;
    try {
      await commit(d => { d.entries = (d.entries || []).filter(x => x.id !== e.id); }, `Ledger: remove entry for ${teamName(e.rosterId)}`);
      toast('Entry removed.');
      renderLedger();
    } catch (err) { toast(err.message); }
  });
}

export function ledgerSummary() {
  const out = entries().filter(e => e.type === 'out').reduce((s, e) => s + Number(e.amount), 0);
  const inn = entries().filter(e => e.type === 'in').reduce((s, e) => s + Number(e.amount), 0);
  const due = awards().filter(a => a.recipient != null && !a.paid);
  return { inn, out, held: inn - out, pool: fee() * S.rosters.length, due };
}

export function renderLedger() {
  const el = $('#ledger-output');
  el.classList.remove('loading-block');
  if (!S.ledger) { el.innerHTML = '<div class="panel empty-state">The ledger file did not load. Refresh to try again.</div>'; return; }
  el.innerHTML = `<div class="stat-grid">${summaryHTML()}</div>${poolHTML()}${duesHTML()}${historyHTML()}${adminHTML()}`;
  bind();
}
