import { CFG, $, $$, setStatus, toast, loadAll, loadMatchups, loadBracket, loadLedger, loadTransactions } from './core.js';
import { renderDashboard } from './dashboard.js';
import { renderStandings } from './standings.js';
import { renderReport } from './report.js';
import { renderDraft } from './draft.js';
import { renderAnalytics } from './analytics.js';
import { renderLedger } from './ledger.js';

const NAV = [['dashboard', 'Home'], ['standings', 'Standings'], ['report', 'League Report'], ['draft', 'Draft'], ['analytics', 'Data Lab'], ['ledger', 'Ledger'], ['charter', 'Charter']];
const ALIASES = { payments: 'ledger', autopsy: 'dashboard', contacts: 'dashboard' };

function show(view) {
  view = ALIASES[view] || view;
  if (!$(`#view-${view}`)) view = 'dashboard';
  $$('.view').forEach(x => x.classList.toggle('active', x.id === `view-${view}`));
  $$('.nav-link').forEach(x => x.classList.toggle('active', x.dataset.view === view));
  $('#mobile-menu').classList.remove('open');
  history.replaceState(null, '', `#${view}`);
  scrollTo(0, 0);
}
window.show = show;
window.toast = toast;

function nav() {
  const html = NAV.map(([v, l]) => `<button class="nav-link" data-view="${v}">${l}</button>`).join('');
  $('#desktop-nav').innerHTML = html;
  $('#mobile-menu').innerHTML = html;
  $('#menu-button').onclick = () => $('#mobile-menu').classList.toggle('open');
  $('#sleeper-link').href = `https://sleeper.com/leagues/${CFG.leagueId}`;
  // Delegated so links rendered later (dashboard tiles, report signals) work without rebinding.
  document.addEventListener('click', e => {
    const t = e.target.closest('[data-view],[data-jump]');
    if (t) show(t.dataset.view || t.dataset.jump);
  });
}

function renderAll() {
  const steps = [renderStandings, renderDraft, renderReport, renderAnalytics, renderLedger, renderDashboard];
  steps.forEach(fn => { try { fn(); } catch (e) { console.error(fn.name, e); } });
}

async function refresh() {
  const btn = $('#refresh-report');
  btn.disabled = true;
  btn.textContent = 'Refreshing…';
  try {
    await Promise.all([loadMatchups(), loadBracket(), loadLedger(), loadTransactions()]);
    renderAll();
    toast('Refreshed with the latest scores.');
  } catch (e) {
    console.error(e);
    toast('Could not refresh right now. Try again shortly.');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Refresh report';
  }
}

async function boot() {
  nav();
  const h = location.hash.slice(1);
  if (!h.startsWith('charter-')) show(h || 'dashboard');
  $('#refresh-report').onclick = refresh;
  setStatus('', 'Connecting');
  try {
    await loadAll();
    renderAll();
    if (typeof window.charter === 'function') window.charter();
    setStatus('live', 'Live Sleeper data');
  } catch (e) {
    console.error(e);
    setStatus('error', 'Data unavailable');
    $$('.loading-block').forEach(x => { x.innerHTML = '<div class="empty-state error">League data did not load. Refresh to try again.</div>'; });
  }
}

boot();
