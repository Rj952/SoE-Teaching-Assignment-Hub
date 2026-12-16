// Leave & Duties: Contracts/Admin officer enters leave, supervision and duty records; the Director approves.
import { esc, $, on, toast, modal, opt, field, emptyState } from '../ui.js';
import { facName, fmtDate, today, LEAVE_TYPE, termLabel, currentAY, fmtDateTime } from '../rules.js';
import { exportCSV, exportXLSX } from '../export.js';

const TABS = [['leave', 'Leave & release'], ['duties', 'Admin duties'], ['supervision', 'Supervision'], ['queries', 'Faculty queries']];

export function render(App, el) {
  const st = App.state.rec || (App.state.rec = { tab: 'leave' });
  const S = App.S;
  const pend = S.leave.filter(l => l.status === 'pending').length + S.duties.filter(d => d.status === 'pending').length;
  el.innerHTML = `${App.role === 'director' && pend ? `<div class="notice" role="note"><b>${pend} record${pend === 1 ? '' : 's'} waiting for your approval.</b></div>` : ''}
    <div class="tabs big" role="tablist">${TABS.map(([k, l]) => `<button role="tab" class="tab" data-rt="${k}" aria-selected="${st.tab === k}">${l}</button>`).join('')}</div><div id="rec-body" role="tabpanel"></div>`;
  on(el, 'click', '[data-rt]', (e, b) => { st.tab = b.dataset.rt; render(App, el); });
  ({ leave, duties, supervision, queries })[st.tab](App, $('#rec-body', el));
}

const facSel = (S, sel) => `<select name="faculty_id" required>${S.faculty.slice().sort((a, b) => a.full_name.localeCompare(b.full_name)).map(f => opt(f.id, f.full_name, sel)).join('')}</select>`;

function leave(App, el) {
  const S = App.S; const td = today();
  const list = S.leave.filter(l => l.end_date >= td).sort((a, b) => a.start_date.localeCompare(b.start_date));
  const cols = [{ label: 'Faculty', get: l => facName(S, l.faculty_id) }, { label: 'Type', get: l => LEAVE_TYPE[S.ix.leavePriv.get(l.id)?.leave_type] }, { label: 'Full/partial', get: l => l.is_full ? 'Full' : 'Partial' }, { label: 'Courses released', get: l => l.courses_released }, { label: 'Start', get: l => l.start_date }, { label: 'End', get: l => l.end_date }, { label: 'Status', get: l => l.status }, { label: 'Approved by', get: l => S.ix.user.get(l.approved_by)?.full_name || '' }, { label: 'Approval date', get: l => l.approval_date || '' }];
  el.innerHTML = `<div class="toolbar"><button class="btn btn-primary" id="add-l">Add leave or release</button><div class="toolbar-end"><button class="btn" data-x="csv">CSV</button><button class="btn" data-x="xlsx">Excel</button></div></div>
    ${list.length ? `<div class="table-wrap"><table class="data"><thead><tr><th scope="col">Faculty</th><th scope="col">Type</th><th scope="col">Full / partial</th><th scope="col">Dates</th><th scope="col">Reason &amp; document</th><th scope="col">Status</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead>
    <tbody>${list.map(l => { const p = S.ix.leavePriv.get(l.id) || {}; return `<tr><th scope="row">${esc(facName(S, l.faculty_id))}</th><td>${esc(LEAVE_TYPE[p.leave_type] || '')}</td><td>${l.is_full ? 'Full (hard block)' : `Partial: ${l.courses_released} course(s) released`}</td><td>${fmtDate(l.start_date)} to ${fmtDate(l.end_date)}</td><td class="small">${esc(p.reason || '')}${p.document ? `<br>📄 ${esc(p.document)}` : ''}</td>
      <td>${l.status === 'approved' ? `Approved ${fmtDate(l.approval_date)}` : '<span class="flag flag-amber">Awaiting Director</span>'}</td>
      <td class="actions"><button class="btn btn-sm" data-le="${l.id}">Edit</button>${App.role === 'director' && l.status === 'pending' ? `<button class="btn btn-sm btn-primary" data-lap="${l.id}">Approve</button>` : ''}</td></tr>`; }).join('')}</tbody></table></div>` : emptyState('No current or upcoming leave.')}
    <p class="small muted">Ended leave moves to the Archive. Approving full leave blocks new assignments and flags existing ones "Needs reassignment".</p>`;
  $('#add-l', el).onclick = () => leaveDialog(App, null);
  on(el, 'click', '[data-le]', (e, b) => leaveDialog(App, S.leave.find(l => l.id === b.dataset.le)));
  on(el, 'click', '[data-lap]', async (e, b) => { await App.be.approveLeave(b.dataset.lap); toast('Leave approved. Affected sections are flagged.'); App.refresh(); });
  on(el, 'click', '[data-x]', (e, b) => (b.dataset.x === 'csv' ? exportCSV : exportXLSX)('leave-records', cols, list, 'Leave'));
}

async function leaveDialog(App, l) {
  const S = App.S; const p = l ? S.ix.leavePriv.get(l.id) || {} : {};
  const r = await modal({
    title: l ? 'Edit leave record' : 'Add leave or release', wide: true,
    body: `<div class="grid2">${field('Faculty', facSel(S, l?.faculty_id))}
      ${field('Leave type', `<select name="leave_type">${Object.entries(LEAVE_TYPE).map(([k, v]) => opt(k, v, p.leave_type)).join('')}</select>`)}
      ${field('Full or partial', `<select name="is_full">${opt('1', 'Full: unavailable to teach (hard block)', l ? (l.is_full ? '1' : '0') : '1')}${opt('0', 'Partial release: fewer courses', l ? (l.is_full ? '1' : '0') : '1')}</select>`)}
      ${field('Courses released (partial only)', `<input type="number" min="0" max="6" name="courses_released" value="${l?.courses_released ?? 0}">`)}
      ${field('Start date', `<input type="date" name="start_date" required value="${esc(l?.start_date || '')}">`)}${field('End date', `<input type="date" name="end_date" required value="${esc(l?.end_date || '')}">`)}
      ${field('Reason (private)', `<textarea name="reason" rows="2">${esc(p.reason || '')}</textarea>`, 'Seen only by the lecturer, Director and Contracts/Admin. Schedulers see dates only.')}
      ${field('Supporting document (file name)', `<input name="document" value="${esc(p.document || '')}">`, 'In the live system this uploads to a private storage bucket.')}
      ${App.role === 'director' ? field('Status', `<select name="status">${opt('approved', 'Approved', l?.status || 'approved')}${opt('pending', 'Pending', l?.status)}</select>`) : `<p class="small">New records wait for the Director's approval before they take effect.</p>`}</div>`,
    actions: [{ label: 'Cancel', value: 'cancel', noValidate: true }, { label: 'Save', value: 'save', primary: true }],
    onOpen: api => api.setValidator((v, f) => f.end_date.value < f.start_date.value ? 'End date must be on or after the start date.' : (f.is_full.value === '0' && +f.courses_released.value < 1 ? 'A partial release must release at least one course.' : null)),
  });
  if (r.value !== 'save') return;
  const d = r.data;
  const rec = { ...(l ? { id: l.id } : {}), faculty_id: d.faculty_id, is_full: d.is_full === '1', courses_released: d.is_full === '1' ? 0 : +d.courses_released, start_date: d.start_date, end_date: d.end_date };
  if (d.status) rec.status = d.status;
  try { await App.be.saveLeave(rec, { leave_type: d.is_full === '0' && d.leave_type !== 'partial_release' ? d.leave_type : d.leave_type, reason: d.reason, document: d.document || null }); toast('Leave saved.'); App.refresh(); }
  catch (e) { toast(e.message, 'error'); }
}

function duties(App, el) {
  const S = App.S; const ay = currentAY(S);
  const list = S.duties.filter(d => d.academic_year_id >= ay.id).sort((a, b) => facName(S, a.faculty_id).localeCompare(facName(S, b.faculty_id)));
  el.innerHTML = `<div class="toolbar"><button class="btn btn-primary" id="add-d">Add duty</button></div>
    ${list.length ? `<div class="table-wrap"><table class="data"><thead><tr><th scope="col">Faculty</th><th scope="col">Duty type</th><th scope="col">Title</th><th scope="col">When</th><th scope="col">Status</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead>
    <tbody>${list.map(d => `<tr><th scope="row">${esc(facName(S, d.faculty_id))}</th><td>${esc(S.duty_types.find(t => t.code === d.duty_type)?.label)}</td><td>${esc(d.title)}</td><td>${d.term_id ? esc(termLabel(S, d.term_id)) : esc(S.ix.year.get(d.academic_year_id)?.label) + ' (whole year)'}</td>
      <td>${d.status === 'approved' ? 'Approved' : '<span class="flag flag-amber">Awaiting Director</span>'}</td><td class="actions"><button class="btn btn-sm" data-de="${d.id}">Edit</button>${App.role === 'director' && d.status === 'pending' ? `<button class="btn btn-sm btn-primary" data-dap="${d.id}">Approve</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : emptyState('No duties recorded.')}`;
  $('#add-d', el).onclick = () => dutyDialog(App, null);
  on(el, 'click', '[data-de]', (e, b) => dutyDialog(App, S.duties.find(d => d.id === b.dataset.de)));
  on(el, 'click', '[data-dap]', async (e, b) => { await App.be.approveDuty(b.dataset.dap); toast('Duty approved.'); App.refresh(); });
}

async function dutyDialog(App, d) {
  const S = App.S;
  const types = S.duty_types.filter(t => t.category !== 'supervision');
  const r = await modal({
    title: d ? 'Edit duty' : 'Add duty', wide: true,
    body: `<div class="grid2">${field('Faculty', facSel(S, d?.faculty_id))}
      ${field('Duty type', `<select name="duty_type">${types.map(t => opt(t.code, t.label, d?.duty_type)).join('')}</select>`)}
      ${field('Title', `<input name="title" required value="${esc(d?.title || '')}" placeholder="e.g. Chair, Examinations Committee">`)}
      ${field('Academic year', `<select name="academic_year_id">${S.academic_years.filter(y => y.end_date >= today()).map(y => opt(y.id, y.label, d?.academic_year_id || currentAY(S).id)).join('')}</select>`)}
      ${field('Term', `<select name="term_id"><option value="">Whole academic year</option>${App.activeTerms().map(t => opt(t.id, termLabel(S, t.id), d?.term_id)).join('')}</select>`)}
      ${field('Start date', `<input type="date" name="start_date" value="${esc(d?.start_date || '')}">`)}${field('End date', `<input type="date" name="end_date" value="${esc(d?.end_date || '')}">`)}</div>`,
    actions: [{ label: 'Cancel', value: 'cancel', noValidate: true }, { label: 'Save', value: 'save', primary: true }],
  });
  if (r.value !== 'save') return;
  const x = r.data;
  await App.be.saveDuty({ ...(d ? { id: d.id } : {}), faculty_id: x.faculty_id, duty_type: x.duty_type, title: x.title, academic_year_id: x.academic_year_id, term_id: x.term_id || null, start_date: x.start_date || null, end_date: x.end_date || null });
  toast('Duty saved.'); App.refresh();
}

function supervision(App, el) {
  const S = App.S;
  const list = S.supervision.filter(s => ['active', 'writing_up'].includes(s.student_status)).sort((a, b) => facName(S, a.faculty_id).localeCompare(facName(S, b.faculty_id)));
  el.innerHTML = `<div class="toolbar"><button class="btn btn-primary" id="add-s">Add supervision</button><span class="small muted">Student identifier only: never the full student record.</span></div>
    ${list.length ? `<div class="table-wrap"><table class="data"><thead><tr><th scope="col">Faculty</th><th scope="col">Student ID</th><th scope="col">Level</th><th scope="col">Role</th><th scope="col">Status</th><th scope="col">Start</th><th scope="col">Expected completion</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead>
    <tbody>${list.map(s => `<tr><th scope="row">${esc(facName(S, s.faculty_id))}</th><td>${esc(s.student_ref)}</td><td>${esc(s.level)}</td><td>${s.role === 'main' ? 'Main' : 'Co-supervisor'}</td><td>${esc(s.student_status.replace('_', ' '))}</td><td>${fmtDate(s.start_date)}</td><td>${fmtDate(s.expected_completion)}</td><td><button class="btn btn-sm" data-se="${s.id}">Edit</button></td></tr>`).join('')}</tbody></table></div>` : emptyState('No supervision recorded.')}`;
  $('#add-s', el).onclick = () => supDialog(App, null);
  on(el, 'click', '[data-se]', (e, b) => supDialog(App, S.supervision.find(s => s.id === b.dataset.se)));
}

async function supDialog(App, s) {
  const S = App.S;
  const r = await modal({
    title: s ? 'Edit supervision' : 'Add supervision', wide: true,
    body: `<div class="grid2">${field('Faculty', facSel(S, s?.faculty_id))}
      ${field('Student identifier', `<input name="student_ref" required value="${esc(s?.student_ref || '')}" placeholder="e.g. STU-24-0193">`)}
      ${field('Level', `<select name="level">${['MA', 'MPhil', 'PhD', 'EdD', 'UG project'].map(x => opt(x, x, s?.level)).join('')}</select>`)}
      ${field('Role', `<select name="role">${opt('main', 'Main supervisor', s?.role)}${opt('co', 'Co-supervisor', s?.role)}</select>`)}
      ${field('Student status', `<select name="student_status">${[['active', 'Active'], ['writing_up', 'Writing up'], ['completed', 'Completed'], ['withdrawn', 'Withdrawn']].map(([k, v]) => opt(k, v, s?.student_status)).join('')}</select>`)}
      ${field('Academic year', `<select name="academic_year_id">${S.academic_years.map(y => opt(y.id, y.label, s?.academic_year_id || currentAY(S).id)).join('')}</select>`)}
      ${field('Start date', `<input type="date" name="start_date" value="${esc(s?.start_date || '')}">`)}${field('Expected completion', `<input type="date" name="expected_completion" value="${esc(s?.expected_completion || '')}">`)}</div>`,
    actions: [{ label: 'Cancel', value: 'cancel', noValidate: true }, { label: 'Save', value: 'save', primary: true }],
  });
  if (r.value !== 'save') return;
  const x = r.data;
  await App.be.saveSupervision({ ...(s ? { id: s.id } : {}), faculty_id: x.faculty_id, student_ref: x.student_ref.trim(), level: x.level, role: x.role, student_status: x.student_status, academic_year_id: x.academic_year_id, term_id: null, start_date: x.start_date || null, expected_completion: x.expected_completion || null });
  toast('Supervision saved.'); App.refresh();
}

function queries(App, el) {
  const S = App.S;
  const list = S.queries.slice().sort((a, b) => b.at.localeCompare(a.at));
  el.innerHTML = list.length ? `<ul class="stack">${list.map(q => `<li class="panel q-${q.status}"><b>${esc(facName(S, q.faculty_id))}</b> · ${esc(q.target_table)} · ${fmtDateTime(q.at)} · ${esc(q.status)}<p class="quote">“${esc(q.body)}”</p>${q.response ? `<p class="small">Reply: ${esc(q.response)}</p>` : `<button class="btn btn-sm" data-qa="${q.id}">Reply</button>`}</li>`).join('')}</ul>` : emptyState('No queries.');
  on(el, 'click', '[data-qa]', async (e, b) => {
    const r = await modal({ title: 'Reply to query', body: field('Reply', '<textarea name="resp" rows="3" required></textarea>'), actions: [{ label: 'Cancel', value: 'cancel', noValidate: true }, { label: 'Send', value: 'go', primary: true }] });
    if (r.value !== 'go') return; await App.be.answerQuery(b.dataset.qa, r.data.resp); toast('Reply sent.'); App.refresh();
  });
}
