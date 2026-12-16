// People & Access: the System Administrator adds people, gives them roles, links coordinators
// to programmes, and deactivates leavers. Every change is logged in the Audit Log.
import { esc, $, $$, on, toast, modal, opt, field, kpi, emptyState, paged, pager, confirmBox } from '../ui.js';
import { exportCSV, exportXLSX } from '../export.js';

export const ROLE_INFO = {
  system_admin: ['System Administrator', 'Adds people, gives roles, deactivates leavers. Sees no teaching, leave or contract detail.'],
  director: ['Director / Head', 'Approves overrides, leave and duties; sets the course limit and weightings.'],
  ug_scheduler: ['UG Scheduler', 'Builds and edits the undergraduate schedule.'],
  pg_scheduler: ['PG Scheduler', 'Builds and edits the graduate schedule.'],
  contracts_officer: ['Contracts / Admin officer', 'Adjunct contracts; enters leave, duties and supervision.'],
  coordinator: ['Programme Coordinator', 'Requests sections for their programmes; sees the UG + PG schedule and their lecturers\' workload; can ask the Director to approve an over-limit assignment.'],
  faculty: ['Faculty', 'Sees and acknowledges their own teaching.'],
};
const TYPE = { full_time: 'Full-time', part_time: 'Part-time', adjunct: 'Adjunct' };
const rolesOf = (S, id) => S.user_roles.filter(r => r.user_id === id).map(r => r.role);
const progsOf = (S, id) => S.programme_coordinators.filter(p => p.user_id === id).map(p => p.programme_id);
const roleChips = roles => roles.length ? roles.map(r => `<span class="chip chip-${r === 'system_admin' || r === 'director' ? 'key' : 'role'}">${esc(ROLE_INFO[r]?.[0] || r)}</span>`).join(' ') : '<span class="flag flag-amber"><span class="flag-dot" aria-hidden="true"></span>No role: cannot use the Hub</span>';

export function render(App, el) {
  const S = App.S;
  const st = App.state.people || (App.state.people = { q: '', role: '', inactive: false, page: 1 });
  const all = S.users.map(u => ({ ...u, roles: rolesOf(S, u.id), fac: S.ix.fac.get(u.faculty_id) }));
  const q = st.q.trim().toLowerCase();
  const rows = all.filter(u => (st.inactive || u.active !== false)
    && (!st.role || (st.role === 'none' ? !u.roles.length : u.roles.includes(st.role)))
    && (!q || [u.full_name, u.email, u.fac?.staff_id, u.fac?.department].some(v => (v || '').toLowerCase().includes(q))))
    .sort((a, b) => a.full_name.localeCompare(b.full_name));
  const active = all.filter(u => u.active !== false);
  const info = paged(rows, st.page, 40);
  const prog = id => S.programmes.find(p => p.id === id)?.name || '';
  const cols = [{ label: 'Name', get: u => u.full_name }, { label: 'Email', get: u => u.email }, { label: 'Roles', get: u => u.roles.map(r => ROLE_INFO[r][0]).join('; ') },
    { label: 'Programmes', get: u => progsOf(S, u.id).map(prog).join('; ') }, { label: 'Staff ID', get: u => u.fac?.staff_id || '' },
    { label: 'Type', get: u => TYPE[u.fac?.type] || '' }, { label: 'Department', get: u => u.fac?.department || '' }, { label: 'Status', get: u => u.active === false ? 'Deactivated' : 'Active' }];

  el.innerHTML = `<p class="lede-sm">Add everyone who needs the Hub and give them the right role. A person can only sign in once they are listed here and active.</p>
    <div class="kpis">${kpi('Active people', active.length)}${kpi('System Administrators', active.filter(u => u.roles.includes('system_admin')).length, active.filter(u => u.roles.includes('system_admin')).length < 2 ? 'amber' : '', active.filter(u => u.roles.includes('system_admin')).length < 2 ? 'Add a back-up administrator' : '')}
      ${kpi('Faculty', active.filter(u => u.roles.includes('faculty')).length)}${kpi('Coordinators', active.filter(u => u.roles.includes('coordinator')).length)}${kpi('Deactivated', all.length - active.length)}</div>
    <div class="toolbar">
      <button class="btn btn-primary" id="pp-add">Add person</button>
      <label class="inline-field"><span>Search</span><input type="search" id="pp-q" value="${esc(st.q)}" placeholder="Name, email, staff ID"></label>
      <label class="inline-field"><span>Role</span><select id="pp-role"><option value="">All roles</option>${Object.keys(ROLE_INFO).map(r => opt(r, ROLE_INFO[r][0], st.role)).join('')}${opt('none', 'No role', st.role)}</select></label>
      <label class="check"><input type="checkbox" id="pp-in" ${st.inactive ? 'checked' : ''}> Show deactivated</label>
      <div class="toolbar-end"><button class="btn" data-x="csv">CSV</button><button class="btn" data-x="xlsx">Excel</button></div>
    </div>
    ${rows.length ? `<div class="table-wrap"><table class="data"><thead><tr><th scope="col">Name</th><th scope="col">Email</th><th scope="col">Roles</th><th scope="col">Teaching profile</th><th scope="col">Status</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead>
    <tbody>${info.rows.map(u => `<tr class="${u.active === false ? 'row-muted' : ''}"><th scope="row">${esc(u.full_name)}${u.id === S.me.id ? ' <span class="muted small">(you)</span>' : ''}</th><td>${esc(u.email)}</td>
      <td>${roleChips(u.roles)}${progsOf(S, u.id).length ? `<div class="small muted">Coordinates: ${esc(progsOf(S, u.id).map(prog).join(', '))}</div>` : ''}</td>
      <td class="small">${u.fac ? `${esc(u.fac.staff_id)} · ${esc(TYPE[u.fac.type])}${u.fac.department ? ' · ' + esc(u.fac.department) : ''}` : '<span class="muted">None</span>'}</td>
      <td>${u.active === false ? '<span class="flag flag-grey"><span class="flag-dot" aria-hidden="true"></span>Deactivated</span>' : 'Active'}</td>
      <td class="actions"><button class="btn btn-sm" data-pe="${u.id}" aria-label="Edit ${esc(u.full_name)}">Edit</button></td></tr>`).join('')}</tbody></table></div>${pager(info, 'people')}` : emptyState('No one matches these filters.')}
    <details class="panel help"><summary>What each role can do</summary><dl class="role-list">${Object.entries(ROLE_INFO).map(([, [l, d]]) => `<dt>${esc(l)}</dt><dd>${esc(d)}</dd>`).join('')}</dl>
      <p class="small">The Director is notified whenever someone gains or loses a key role (System Administrator, Director, Scheduler, Contracts) or is deactivated. The Hub always keeps at least one active System Administrator.</p></details>`;

  $('#pp-add', el).onclick = () => personDialog(App, null);
  on(el, 'click', '[data-pe]', (e, b) => personDialog(App, S.users.find(u => u.id === b.dataset.pe)));
  const q$ = $('#pp-q', el);
  q$.oninput = () => { st.q = q$.value; st.page = 1; App.render(); const n = $('#pp-q'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); };
  $('#pp-role', el).onchange = e => { st.role = e.target.value; st.page = 1; App.render(); };
  $('#pp-in', el).onchange = e => { st.inactive = e.target.checked; st.page = 1; App.render(); };
  on(el, 'click', '[data-page]', (e, b) => { st.page = +b.dataset.page.split(':')[1]; App.render(); });
  on(el, 'click', '[data-x]', (e, b) => (b.dataset.x === 'csv' ? exportCSV : exportXLSX)('hub-people', cols, rows, 'People'));
}

async function personDialog(App, u) {
  const S = App.S;
  const roles = u ? rolesOf(S, u.id) : [];
  const progs = u ? progsOf(S, u.id) : [];
  const f = u ? S.ix.fac.get(u.faculty_id) : null;
  const depts = [...new Set(S.faculty.map(x => x.department).filter(Boolean))].sort();
  const isMe = u && u.id === S.me.id;
  const r = await modal({
    title: u ? `Edit ${u.full_name}` : 'Add a person', wide: true,
    body: `<div class="grid2">
        ${field('Full name, with title', `<input name="full_name" required autocomplete="off" value="${esc(u?.full_name || '')}" placeholder="e.g. Dr. Jane Brown">`)}
        ${field('Staff email', `<input type="email" name="email" required autocomplete="off" value="${esc(u?.email || '')}">`, 'They sign in with this address.')}
      </div>
      <fieldset class="fs"><legend>Roles</legend><div class="role-checks">
        ${Object.entries(ROLE_INFO).map(([k, [l, d]]) => `<label class="role-check"><input type="checkbox" name="role" value="${k}" ${roles.includes(k) ? 'checked' : ''} ${isMe && k === 'system_admin' ? 'data-self-admin' : ''}><span><b>${esc(l)}</b><span class="small muted">${esc(d)}</span></span></label>`).join('')}
      </div></fieldset>
      <fieldset class="fs" id="pd-progs" ${roles.includes('coordinator') ? '' : 'hidden'}><legend>Programmes they coordinate</legend><div class="role-checks two">
        ${S.programmes.map(p => `<label class="check"><input type="checkbox" name="programme" value="${p.id}" ${progs.includes(p.id) ? 'checked' : ''}> ${esc(p.name)} <span class="muted small">(${esc(p.level)})</span></label>`).join('')}
      </div></fieldset>
      <fieldset class="fs" id="pd-fac" ${roles.includes('faculty') || roles.includes('coordinator') || f ? '' : 'hidden'}><legend>Teaching profile</legend>
        <p class="small muted">Needed for anyone who teaches. Schedulers assign courses to this profile.</p>
        <div class="grid2">
          ${field('Staff ID', `<input name="staff_id" value="${esc(f?.staff_id || '')}" autocomplete="off">`)}
          ${field('Type', `<select name="ftype">${Object.entries(TYPE).map(([k, v]) => opt(k, v, f?.type || 'full_time')).join('')}</select>`)}
          ${field('Department', `<input name="department" list="pd-depts" value="${esc(f?.department || '')}"><datalist id="pd-depts">${depts.map(d => `<option value="${esc(d)}">`).join('')}</datalist>`)}
          ${field('Expertise', `<input name="expertise" value="${esc((f?.expertise || []).join(', '))}">`, 'Separate with commas. Helps match lecturers to courses.')}
        </div></fieldset>
      ${u ? `<fieldset class="fs"><legend>Status</legend><label class="check"><input type="checkbox" name="active" ${u.active !== false ? 'checked' : ''} ${isMe ? 'disabled' : ''}> Active: can sign in${f ? ' and be assigned to teach' : ''}</label>
        ${isMe ? '<p class="small muted">You cannot deactivate your own account.</p>' : '<p class="small muted">Deactivate leavers instead of deleting them, so their past records and history stay intact.</p>'}</fieldset>` : '<p class="small">After saving, the person can sign in with their email. In the live system they get a one-time sign-in link; no password to share.</p>'}`,
    actions: [{ label: 'Cancel', value: 'cancel', noValidate: true }, { label: u ? 'Save changes' : 'Add person', value: 'save', primary: true }],
    onOpen: api => {
      const form = api.form;
      const sync = () => {
        const rs = $$('input[name=role]:checked', form).map(x => x.value);
        $('#pd-progs', form).hidden = !rs.includes('coordinator');
        $('#pd-fac', form).hidden = !(rs.includes('faculty') || rs.includes('coordinator') || f);
      };
      on(form, 'change', 'input[name=role]', sync);
      api.setValidator((v, fm) => {
        const rs = $$('input[name=role]:checked', fm).map(x => x.value);
        if (!fm.full_name.value.trim()) return 'Enter the person\'s name.';
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(fm.email.value.trim())) return 'Enter a valid email address.';
        if (!rs.length) return 'Give the person at least one role.';
        if ((rs.includes('faculty') || rs.includes('coordinator')) && !fm.staff_id.value.trim()) return 'Enter a staff ID for the teaching profile.';
        if (rs.includes('coordinator') && !$$('input[name=programme]:checked', fm).length) return 'Choose at least one programme for this coordinator.';
        if (isMe && !rs.includes('system_admin') && !S.users.some(x => x.id !== u.id && x.active !== false && rolesOf(S, x.id).includes('system_admin')))
          return 'You are the only System Administrator. Give someone else that role first.';
        return null;
      });
    },
  });
  if (r.value !== 'save') return;
  const fm = r.form;
  const rs = $$('input[name=role]:checked', fm).map(x => x.value);
  const teaches = rs.includes('faculty') || rs.includes('coordinator') || !!f;
  const active = u ? (isMe ? true : fm.active.checked) : true;
  const person = {
    id: u?.id, full_name: fm.full_name.value.trim(), email: fm.email.value.trim(), active, roles: rs,
    programmes: rs.includes('coordinator') ? $$('input[name=programme]:checked', fm).map(x => x.value) : [],
    faculty: teaches && fm.staff_id.value.trim() ? { staff_id: fm.staff_id.value.trim(), type: fm.ftype.value, department: fm.department.value.trim(),
      expertise: fm.expertise.value.split(',').map(x => x.trim()).filter(Boolean), availability: f?.availability || null } : null,
  };
  if (u && u.active !== false && !active) {
    const n = await App.be.openAssignments(u.faculty_id);
    const ok = await confirmBox(`Deactivate ${u.full_name}?`, `They will no longer be able to sign in${u.faculty_id ? ' or be given new teaching' : ''}. ${n ? `They still hold ${n} current or upcoming section${n === 1 ? '' : 's'}; tell the schedulers so these can be reassigned. ` : ''}Their past records are kept. You can reactivate them later.`, 'Deactivate', true);
    if (!ok) return;
  }
  try {
    await App.be.savePerson(person);
    toast(u ? `${person.full_name} updated.` : `${person.full_name} added. They can now sign in with ${person.email}.`);
    App.refresh();
  } catch (e) { toast(e.message, 'error'); }
}
