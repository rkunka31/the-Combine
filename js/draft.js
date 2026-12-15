import { S, $, esc, fmt, team, owner, rosterById, maxpf, season, standings, playoffResults, pickLabel, teamCell } from './core.js';
import { DRAFT_REVIEW_HTML } from './draft-archive.js';
import { shareButton } from './share.js';

const ROUNDS = [1, 2, 3];
const FUTURE = [2028, 2029];
const NEXT = 2027;

export function pickOwner(year, round, originalId) {
  const moved = S.tradedPicks.find(p => Number(p.season) === year && Number(p.round) === round && Number(p.roster_id) === Number(originalId));
  return Number(moved?.owner_id ?? originalId);
}

// Charter 6.2: non-playoff teams by MaxPF low→high, then playoff teams by inverse finish, champion last.
export function draftOrder() {
  const sea = season();
  const table = standings();
  const { place, outIn } = playoffResults();
  const out = table.filter(x => x.status === 'out').sort((a, b) => maxpf(a.r) - maxpf(b.r));
  const inn = table.filter(x => x.status !== 'out').map(x => {
    const id = x.r.roster_id;
    const finish = place.get(id);
    // Unresolved teams are slotted by how far they could still finish, then by seed.
    const est = finish ?? (outIn.get(id) === 1 ? 5.5 : outIn.get(id) === 2 ? 3.5 : x.seed / 10);
    return { ...x, finish, est };
  }).sort((a, b) => b.est - a.est || b.seed - a.seed);
  return [
    ...out.map(x => ({ r: x.r, basis: `MaxPF ${fmt(maxpf(x.r))}`, locked: sea.regDone, playoff: false })),
    ...inn.map(x => ({ r: x.r, basis: x.finish ? finishLabel(x.finish) : outIn.has(x.r.roster_id) ? `Out in round ${outIn.get(x.r.roster_id)}` : `Playoff seed ${x.seed}`, locked: !!x.finish, playoff: true })),
  ].map((x, i) => ({ ...x, slot: i + 1 }));
}

const finishLabel = n => n === 1 ? 'Champion' : n === 2 ? 'Runner-up' : `Finished ${n}${n === 3 ? 'rd' : 'th'}`;

function picksFor(year, rosterId) {
  const owned = [], gone = [];
  S.rosters.forEach(orig => ROUNDS.forEach(round => {
    const holder = pickOwner(year, round, orig.roster_id);
    if (holder === rosterId) owned.push({ round, orig });
    else if (orig.roster_id === rosterId) gone.push({ round, to: rosterById(holder) });
  }));
  return { owned: owned.sort((a, b) => a.round - b.round), gone: gone.sort((a, b) => a.round - b.round) };
}

const capital = picks => picks.reduce((s, p) => s + (4 - p.round), 0);

function boardHTML(order) {
  const sea = season();
  const anyProjected = order.some(x => !x.locked);
  const rows = order.map(x => {
    const cells = ROUNDS.map(round => {
      const holder = rosterById(pickOwner(NEXT, round, x.r.roster_id));
      const traded = holder.roster_id !== x.r.roster_id;
      return `<td class="pick${traded ? ' traded' : ''}"><span class="pick-no">${pickLabel(round, x.slot)}</span><strong>${esc(team(holder))}</strong>${traded ? `<small>via ${esc(team(x.r))}</small>` : ''}</td>`;
    }).join('');
    return `<tr class="${x.playoff ? 'is-playoff' : ''}"><td class="slot">${x.slot}</td><td>${teamCell(x.r, x.basis)}</td><td><span class="lock ${x.locked ? 'set' : 'proj'}">${x.locked ? 'Set' : 'Projected'}</span></td>${cells}</tr>`;
  });
  const split = order.findIndex(x => x.playoff);
  if (split > 0) rows.splice(split, 0, `<tr class="cutline"><td colspan="6">Playoff teams · inverse finish, champion picks last</td></tr>`);
  const caption = `${NEXT} Rookie Draft · ${anyProjected ? 'playoff slots projected' : 'order set'}`;
  return `<div class="panel" id="draft-board">
    <div class="panel-head"><div><p class="kicker">${NEXT} ROOKIE DRAFT · 3 ROUNDS · LINEAR</p><h2>Draft order</h2></div>
    <p class="panel-note">${sea.regDone ? 'Picks 1–' + order.filter(x => !x.playoff).length + ' are set by regular-season MaxPF.' : 'Projected from current standings.'}${anyProjected ? ' Playoff slots lock as the bracket resolves.' : ''}</p>${shareButton('draft-board', caption)}</div>
    <div class="table-wrap"><table class="data-table draft-table"><thead><tr><th>#</th><th>Original slot</th><th></th>${ROUNDS.map(r => `<th>Round ${r}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>
  </div>`;
}

function haulHTML(order) {
  const slotOf = new Map(order.map(x => [x.r.roster_id, x.slot]));
  const rows = S.rosters.map(r => {
    const { owned } = picksFor(NEXT, r.roster_id);
    const labels = owned.map(p => pickLabel(p.round, slotOf.get(p.orig.roster_id))).sort();
    return { r, owned, labels, score: capital(owned) };
  }).sort((a, b) => b.score - a.score || a.labels[0]?.localeCompare(b.labels[0]));
  return `<div class="panel"><div class="panel-head"><div><p class="kicker">WHO HOLDS ${NEXT}</p><h2>Picks by team</h2></div></div>
    <div class="haul-list">${rows.map(x => `<div class="haul-row">${teamCell(x.r, `${x.owned.length} pick${x.owned.length === 1 ? '' : 's'}`)}<div class="chips">${x.labels.map(l => `<span class="chip${l.startsWith('1.') ? ' gold' : ''}">${l}</span>`).join('') || '<span class="muted">None</span>'}</div></div>`).join('')}</div></div>`;
}

function futureHTML() {
  const rows = S.rosters.map(r => {
    const years = FUTURE.map(y => ({ y, ...picksFor(y, r.roster_id) }));
    return { r, years, score: years.reduce((s, y) => s + capital(y.owned), 0) };
  }).sort((a, b) => b.score - a.score);
  const chips = (y, self) => [
    ...y.owned.map(p => `<span class="chip${p.round === 1 ? ' gold' : ''}">R${p.round}${p.orig.roster_id !== self ? ` <em>${esc(team(p.orig))}</em>` : ''}</span>`),
    ...y.gone.map(p => `<span class="chip gone" title="Traded to ${esc(team(p.to))}">R${p.round} → ${esc(team(p.to))}</span>`),
  ].join('');
  return `<div class="panel"><div class="panel-head"><div><p class="kicker">FUTURE CAPITAL</p><h2>${FUTURE.join(' & ')} picks by team</h2></div><p class="panel-note">Gold = first-rounder. Team name on a chip = acquired pick. Struck chips were traded away.</p></div>
    <div class="table-wrap"><table class="data-table future-table"><thead><tr><th>Team</th>${FUTURE.map(y => `<th>${y}</th>`).join('')}<th>Capital</th></tr></thead><tbody>
    ${rows.map(x => `<tr><td>${teamCell(x.r, owner(x.r))}</td>${x.years.map(y => `<td><div class="chips">${chips(y, x.r.roster_id)}</div></td>`).join('')}<td class="num">${x.score}</td></tr>`).join('')}
    </tbody></table></div><p class="footnote">Capital score: 1st = 3, 2nd = 2, 3rd = 1, summed across ${FUTURE.join(' and ')}.</p></div>`;
}

function archiveHTML() {
  const picks = S.startupPicks || [];
  const board = picks.length ? `<div class="startup-grid">${picks.map(p => {
    const name = `${p.metadata?.first_name || ''} ${p.metadata?.last_name || ''}`.trim();
    return `<div class="startup-pick"><span>${p.round}.${String(p.draft_slot).padStart(2, '0')} · #${p.pick_no}</span><strong>${esc(name)}</strong><small>${esc(p.metadata?.position || '')} · ${esc(team(rosterById(p.roster_id)))}</small></div>`;
  }).join('')}</div>` : '<p class="muted">Startup draft board did not load.</p>';
  const rounds = picks.length ? Math.max(...picks.map(p => p.round)) : 0;
  return `<details class="panel archive" id="draft-archive"><summary><div><p class="kicker">ARCHIVE</p><h2>2026 startup draft</h2></div><span class="muted">${picks.length ? `${rounds} rounds · ${picks.length} picks` : ''} · Board and review</span></summary>
    <div class="archive-body"><details class="sub-archive"><summary>Full draft board</summary>${board}</details>
    <details class="sub-archive"><summary>Draft review</summary><article class="report-copy">${DRAFT_REVIEW_HTML}</article></details></div></details>`;
}

export function renderDraft() {
  const order = draftOrder();
  $('#draft-output').innerHTML = `<div class="draft-grid-layout">${boardHTML(order)}${haulHTML(order)}</div>${futureHTML()}${archiveHTML()}`;
}

export function draftPreview(n = 5) {
  return draftOrder().slice(0, n).map(x => ({ ...x, holder: rosterById(pickOwner(NEXT, 1, x.r.roster_id)) }));
}
