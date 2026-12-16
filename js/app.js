// SoE Teaching Assignment Hub: app shell, sign-in, navigation and routing.
// Created by Dr. Rohan Jowallah
import { DemoBackend } from './api-demo.js';
import { CONFIG } from './config.js';
import { esc, $, on, toast, modal, opt } from './ui.js';
import { termLabel, today, isActiveTerm, fmtDateTime } from './rules.js';
import * as Board from './views/board.js';
import * as Load from './views/load.js';
import * as Director from './views/director.js';
import * as Coord from './views/coordinator.js';
import * as Mine from './views/myteaching.js';
import * as Contracts from './views/contracts.js';
import * as Rooms from './views/rooms.js';
import * as Records from './views/records.js';
import * as Archive from './views/archive.js';
import * as Audit from './views/audit.js';
import * as People from './views/people.js';
import * as Messages from './views/messages.js';

const ROLE_LABEL = {
  system_admin: 'System Administrator',
  ug_scheduler: 'UG Scheduler', pg_scheduler: 'PG Scheduler', director: 'Director / Head',
  contracts_officer: 'Contracts / Admin officer', coordinator: 'Programme Coordinator', faculty: 'Faculty',
};
const NAV = {
  system_admin: ['people', 'audit'],
  ug_scheduler: ['board', 'messages', 'load', 'rooms', 'contracts', 'archive', 'audit'],
  pg_scheduler: ['board', 'messages', 'load', 'rooms', 'contracts', 'archive', 'audit'],
  director: ['director', 'messages', 'board', 'load', 'rooms', 'contracts', 'records', 'archive', 'audit'],
  contracts_officer: ['contracts', 'records', 'archive'],
  coordinator: ['coordinator', 'messages', 'archive'],
  faculty: ['mine'],
};
const VIEWS = {
  board: ['Scheduler Board', Board], load: ['Faculty Load', Load], director: ['Director Overview', Director],
  coordinator: ['My Programmes', Coord], mine: ['My Teaching', Mine], contracts: ['Adjunct Contracts', Contracts],
  rooms: ['Room Grid', Rooms], records: ['Leave & Duties', Records], archive: ['Archive', Archive], audit: ['Audit Log', Audit], people: ['People & Access', People], messages: ['Messages', Messages],
};

export const App = {
  be: null, S: null, role: null, view: null, term: null, level: 'ALL', state: {},
  canEditLevel(level) { return (level === 'UG' && this.role === 'ug_scheduler') || (level === 'PG' && this.role === 'pg_scheduler'); },
  isOverview() { return ['ug_scheduler', 'pg_scheduler', 'director'].includes(this.role); },
  async refresh() { this.S = await this.be.load(); this.render(); },
  go(view) { location.hash = '#/' + view; },
  activeTerms() { return this.S.terms.filter(t => isActiveTerm(this.S, t.id)).sort((a, b) => a.start_date.localeCompare(b.start_date)); },
  defaultTerm() {
    const act = this.activeTerms(); const td = today();
    return (act.find(t => t.start_date > td) || act[0] || this.S.terms[this.S.terms.length - 1]).id;
  },
  termSelect(id = 'term-select', includePast = false) {
    const terms = includePast ? this.S.terms : this.activeTerms();
    return `<label class="inline-field"><span>Term</span><select id="${id}" data-term-select>${terms.map(t => opt(t.id, termLabel(this.S, t.id) + (t.start_date <= today() && t.end_date >= today() ? ' (current)' : ''), this.term)).join('')}</select></label>`;
  },
};

async function boot() {
  const root = $('#app');
  if (CONFIG.supabaseUrl && CONFIG.supabaseAnonKey) {
    const { SupabaseBackend } = await import('./api-supabase.js');
    App.be = new SupabaseBackend(CONFIG);
  } else {
    App.be = new DemoBackend();
  }
  try { await App.be.init(); } catch (e) { root.innerHTML = `<div class="boot-error" role="alert"><h1>Could not start</h1><p>${esc(e.message)}</p></div>`; return; }
  if (App.be.mode === 'demo') window.__hub = App; // handy for testing the demo
  window.addEventListener('hashchange', () => App.render());
  if (await App.be.resume()) { await afterSignIn(); } else showSignIn();
}

export async function afterSignIn() {
  App.S = await App.be.load();
  const saved = sessionStorage.getItem('soe-hub-role');
  App.role = App.S.roles.includes(saved) ? saved : App.S.roles.find(r => r !== 'faculty') || App.S.roles[0];
  App.level = App.role === 'ug_scheduler' ? 'UG' : App.role === 'pg_scheduler' ? 'PG' : 'ALL';
  App.term = App.defaultTerm();
  if (!location.hash.startsWith('#/') || !NAV[App.role].includes(location.hash.slice(2).split('?')[0])) location.hash = '#/' + NAV[App.role][0];
  App.render();
  toast(`Signed in as ${App.S.me.full_name} · ${ROLE_LABEL[App.role]}.`);
}

// ---------------------------------------------------------------- sign-in
function showSignIn() {
  document.body.classList.add('signin-mode');
  const root = $('#app');
  if (App.be.mode !== 'demo') {
    root.innerHTML = App.be.signInHtml();
    App.be.bindSignIn(root, afterSignIn);
    return;
  }
  const people = App.be.people();
  const group = (title, filter, note) => {
    const list = people.filter(filter);
    return `<section class="persona-group"><h2>${esc(title)}</h2>${note ? `<p class="muted small">${esc(note)}</p>` : ''}
      <div class="persona-grid">${list.map(p => `<button class="persona" data-uid="${p.id}">
        <span class="persona-name">${esc(p.full_name)}</span>
        <span class="persona-role">${p.roles.map(r => ROLE_LABEL[r]).join(' + ')}</span></button>`).join('')}</div></section>`;
  };
  const fac = people.filter(p => p.roles.includes('faculty') && !p.roles.includes('coordinator') && p.active !== false);
  root.innerHTML = `<main id="main" class="signin">
    <div class="signin-hero">
      <p class="eyebrow">School of Education</p>
      <h1 class="display">Teaching<br><span class="hl">Assignment</span> Hub</h1>
      <p class="lede">One shared record of who teaches what, across undergraduate and graduate programmes, with loads, duties and leave counted together.</p>
      <div class="demo-banner" role="note"><strong>Demo mode.</strong> All people, courses and numbers are fictional. Data stays in this browser. Pick a person to see the app as they would.</div>
    </div>
    <div class="signin-people">
      ${group('Scheduling & leadership', p => p.roles.some(r => ['system_admin', 'ug_scheduler', 'pg_scheduler', 'director', 'contracts_officer'].includes(r)) && p.active !== false, 'The System Administrator adds people and gives them roles.')}
      ${group('Programme Coordinators', p => p.roles.includes('coordinator') && p.active !== false, 'Coordinators are also faculty: switch role after signing in.')}
      <section class="persona-group"><h2>Faculty</h2>
        <label class="inline-field"><span>Sign in as</span><select id="fac-pick">${fac.map(p => opt(p.id, p.full_name, '')).join('')}</select></label>
        <button class="btn btn-primary" id="fac-go">Open My Teaching</button>
        <p class="muted small">Try Dr. Andre Campbell (over limit), Prof. Hyacinth Thompson (heavy supervision), Dr. Natalie Edwards (sabbatical) or Dr. Kevin Francis (partial release).</p>
      </section>
      <p><button class="btn btn-ghost btn-sm" id="reset-demo">Reset demo data</button></p>
    </div>
  </main>${footer()}`;
  const go = async id => {
    try { await App.be.signIn(id); } catch (e) { toast(e.message, 'error'); return; }
    document.body.classList.remove('signin-mode'); afterSignIn();
  };
  on(root, 'click', '.persona', (e, b) => go(b.dataset.uid));
  $('#fac-go').onclick = () => go($('#fac-pick').value);
  $('#reset-demo').onclick = async () => { App.be.reset(); await App.be.init(); toast('Demo data reset to the original seed.'); showSignIn(); };
}

const initials = n => n.replace(/^(Dr|Prof|Mr|Mrs|Ms|Miss)\.?\s+/i, '').split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase();
const myProgCodes = S => S.programme_coordinators.filter(p => p.user_id === S.me.id).map(p => S.ix.prog.get(p.programme_id)?.code).filter(Boolean).join(', ');
const footer = () => `<footer class="site-foot"><span>SoE Teaching Assignment Hub</span><span class="credit">Created by Dr. Rohan Jowallah</span></footer>`;

// ---------------------------------------------------------------- shell
App.afterSignIn = () => afterSignIn();
App.render = function () {
  if (!this.S) return;
  document.body.classList.remove('signin-mode');
  let view = location.hash.slice(2).split('?')[0];
  if (!NAV[this.role].includes(view)) view = NAV[this.role][0];
  this.view = view;
  const unread = this.S.notifications.filter(n => !n.read).length;
  const root = $('#app');
  root.innerHTML = `
  <a class="skip" href="#main">Skip to content</a>
  <header class="top">
    <div class="brand"><span class="brand-mark" aria-hidden="true">SoE</span><span class="brand-text">Teaching Assignment <b>Hub</b></span></div>
    <nav class="nav" aria-label="Main">${NAV[this.role].map(v => { const n = v === 'messages' ? Messages.unreadMessages(this.S) : 0; return `<a href="#/${v}" ${v === view ? 'aria-current="page"' : ''}>${VIEWS[v][0]}${n ? ` <span class="nav-n" aria-label="${n} unread">${n}</span>` : ''}</a>`; }).join('')}</nav>
    <div class="who">
      <button class="icon-btn bell" id="bell" aria-label="Notifications, ${unread} unread" aria-haspopup="dialog">🔔${unread ? `<span class="bell-n" aria-hidden="true">${unread}</span>` : ''}</button>
      ${this.S.roles.length > 1 ? `<label class="inline-field role-switch"><span class="sr-only">Role</span><select id="role-pick">${this.S.roles.map(r => opt(r, ROLE_LABEL[r], this.role)).join('')}</select></label>` : `<span class="role-pill">${ROLE_LABEL[this.role]}</span>`}
      <span class="me">${esc(this.S.me.full_name)}</span>
      <button class="btn btn-sm btn-ghost" id="sign-out">Sign out</button>
    </div>
  </header>
  <div class="whoami" role="status" aria-live="polite">
    <span class="whoami-avatar" aria-hidden="true">${esc(initials(this.S.me.full_name))}</span>
    <span>Signed in as <b>${esc(this.S.me.full_name)}</b> · working as <b class="whoami-role">${esc(ROLE_LABEL[this.role])}</b>${this.role === 'coordinator' ? ` for ${esc(myProgCodes(this.S))}` : ''}</span>
    ${this.S.roles.length > 1 ? `<span class="small whoami-hint">You also have: ${esc(this.S.roles.filter(r => r !== this.role).map(r => ROLE_LABEL[r]).join(', '))}. Use the role menu to switch.</span>` : ''}
  </div>
  ${this.be.mode === 'demo' ? '<div class="demo-strip" role="note">Demo data · fictional people and courses · stored only in this browser</div>' : ''}
  <main id="main" tabindex="-1"><h1 class="view-title">${VIEWS[view][0]}</h1><div id="view"></div></main>
  ${footer()}`;
  $('#sign-out').onclick = async () => { await this.be.signOut(); this.S = null; showSignIn(); };
  $('#bell').onclick = () => showNotifications();
  const rp = $('#role-pick');
  if (rp) rp.onchange = () => {
    this.role = rp.value; sessionStorage.setItem('soe-hub-role', this.role);
    this.level = this.role === 'ug_scheduler' ? 'UG' : this.role === 'pg_scheduler' ? 'PG' : 'ALL';
    location.hash = '#/' + NAV[this.role][0]; this.render();
    toast(`You are now working as ${ROLE_LABEL[this.role]} (${this.S.me.full_name}).`);
  };
  const el = $('#view');
  on(el, 'change', '[data-term-select]', (e, s) => { this.term = s.value; this.state.page = {}; this.render(); });
  try { VIEWS[view][1].render(this, el); }
  catch (e) { console.error(e); el.innerHTML = `<p class="form-error" role="alert">Something went wrong drawing this page: ${esc(e.message)}</p>`; }
};

async function showNotifications() {
  const list = App.S.notifications.slice().sort((a, b) => b.created_at.localeCompare(a.created_at));
  const body = list.length ? `<ul class="notes">${list.map(n => `<li class="${n.read ? '' : 'unread'}"><span class="note-type">${esc(n.type.replace(/_/g, ' '))}</span>
    <span class="note-msg">${esc(n.message)}</span><span class="note-at">${fmtDateTime(n.created_at)}</span></li>`).join('')}</ul>` : '<p>No notifications.</p>';
  const extra = (App.role === 'ug_scheduler' || App.role === 'pg_scheduler') ? [{ label: 'Weekly digest', value: 'digest' }] : [];
  const r = await modal({ title: 'Notifications', body, wide: true, actions: [...extra, { label: 'Mark all read', value: 'read' }, { label: 'Close', value: 'close', primary: true }] });
  if (r.value === 'read') { await App.be.markRead(); await App.refresh(); }
  if (r.value === 'digest') Board.weeklyDigest(App);
}

boot();
