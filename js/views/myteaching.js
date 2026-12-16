// My Teaching: a faculty member's own assignments, duties, leave and load. Nothing about anyone else.
import { esc, $, on, toast, modal, field, kpi, tracker, statusBadge, emptyState } from '../ui.js';
import { courseOf, termLabel, loadOf, MODE, STATUS, today, currentAY, nextAY, fmtDate, LEAVE_TYPE, dutiesFor, isActiveTerm } from '../rules.js';
import { exportXLSX, exportPDF, exportICS } from '../export.js';

const TABS = [['year', 'Academic year'], ['next', 'Upcoming year'], ['duties', 'My duties'], ['leave', 'My leave'], ['history', 'My history']];

export function render(App, el) {
  const S = App.S; const fid = S.me.faculty_id;
  const st = App.state.mine || (App.state.mine = { tab: 'year' });
  const ay = currentAY(S), ny = nextAY(S);
  const mySecs = S.sections.filter(s => s.faculty_id === fid && s.status !== 'withdrawn');
  const termsOf = yid => S.terms.filter(t => t.academic_year_id === yid).sort((a, b) => a.seq - b.seq);
  el.innerHTML = `<div class="toolbar"><p class="muted small">Only you, the schedulers and the Director can see this page's details. You cannot see other staff records.</p>
    <div class="toolbar-end"><button class="btn" data-x="pdf">PDF</button><button class="btn" data-x="xlsx">Excel</button><button class="btn" data-x="ics">Add to calendar (.ics)</button></div></div>
    <div class="tabs big" role="tablist">${TABS.map(([k, l]) => `<button role="tab" class="tab" data-mt="${k}" aria-selected="${st.tab === k}">${l}</button>`).join('')}</div>
    <div id="mt-body" role="tabpanel"></div>`;
  on(el, 'click', '[data-mt]', (e, b) => { st.tab = b.dataset.mt; render(App, el); });
  const body = $('#mt-body', el);
  if (st.tab === 'year') body.innerHTML = yearView(App, ay, termsOf(ay.id).filter(t => t.end_date >= today()), mySecs, false);
  if (st.tab === 'next') {
    const has = ny && mySecs.some(s => S.ix.term.get(s.term_id).academic_year_id === ny.id);
    const anyNext = ny && S.sections.some(s => S.ix.term.get(s.term_id)?.academic_year_id === ny.id);
    body.innerHTML = !ny || !anyNext ? `<div class="notice">Not yet available. Your ${ny ? esc(ny.label) : 'next-year'} assignments appear here once the schedulers start entering them.</div>`
      : has ? `<div class="notice">Items stay <b>Provisional</b> until they reach Published.</div>` + yearView(App, ny, termsOf(ny.id), mySecs, true)
        : `<div class="notice">The schedulers have started ${esc(ny.label)}. Nothing is assigned to you yet.</div>`;
  }
  if (st.tab === 'duties') body.innerHTML = dutiesView(App, ay);
  if (st.tab === 'leave') body.innerHTML = leaveView(App);
  if (st.tab === 'history') body.innerHTML = historyView(App, mySecs);

  on(el, 'click', '[data-ack]', async (e, b) => { try { await App.be.facultyRespond(b.dataset.ack, 'acknowledge'); toast('Acknowledged. The scheduler and coordinator can see this.'); App.refresh(); } catch (er) { toast(er.message, 'error'); } });
  on(el, 'click', '[data-query]', async (e, b) => {
    const s = S.ix.sec.get(b.dataset.query);
    const r = await modal({ title: `Query ${courseOf(S, s).code} Section ${s.section_no}`, body: field('What is wrong or unclear?', '<textarea name="msg" rows="3" required></textarea>'), actions: [{ label: 'Cancel', value: 'cancel', noValidate: true }, { label: 'Send query', value: 'go', primary: true }] });
    if (r.value !== 'go' || !r.data.msg.trim()) return;
    await App.be.facultyRespond(s.id, 'query', r.data.msg.trim()); toast('Query sent to the scheduler.'); App.refresh();
  });
  on(el, 'click', '[data-qrec]', async (e, b) => {
    const [table, id] = b.dataset.qrec.split(':');
    const r = await modal({ title: `Query this ${table === 'leave' ? 'leave' : 'duty'} record`, body: field('What is incorrect?', '<textarea name="msg" rows="3" required></textarea>'), actions: [{ label: 'Cancel', value: 'cancel', noValidate: true }, { label: 'Send query', value: 'go', primary: true }] });
    if (r.value !== 'go' || !r.data.msg.trim()) return;
    await App.be.addQuery(table, id, r.data.msg.trim()); toast('Query sent to the Contracts/Admin officer.'); App.refresh();
  });
  on(el, 'click', '[data-x]', (e, b) => {
    const rows = mySecs.filter(s => isActiveTerm(S, s.term_id)).sort((a, b) => a.term_id.localeCompare(b.term_id));
    const cols = [
      { label: 'Term', get: s => termLabel(S, s.term_id) }, { label: 'Code', get: s => courseOf(S, s).code }, { label: 'Title', get: s => courseOf(S, s).title },
      { label: 'Section', get: s => s.section_no }, { label: 'Level', get: s => courseOf(S, s).level }, { label: 'Mode', get: s => MODE[courseOf(S, s).delivery_mode] },
      { label: 'Day / time', get: s => s.day ? `${s.day} ${s.start_time}-${s.end_time}` : '' },
      { label: 'Room / link', get: s => s.room_id ? S.ix.room.get(s.room_id)?.name : s.online_link || '' },
      { label: 'Enrolment / cap', get: s => `${s.actual_enrolment ?? '-'} / ${s.cap ?? '-'}` }, { label: 'Status', get: s => STATUS[s.status].label + (s.status !== 'published' ? ' (provisional)' : '') },
    ];
    const name = 'my-teaching-' + S.me.full_name.replace(/[^a-z]+/gi, '-').toLowerCase();
    if (b.dataset.x === 'pdf') exportPDF(`My Teaching: ${S.me.full_name}`, cols, rows);
    else if (b.dataset.x === 'xlsx') exportXLSX(name, cols, rows, 'My teaching');
    else exportICS(name, rows.map(s => { const c = courseOf(S, s); const t = S.ix.term.get(s.term_id); return { uid: s.id, day: s.day, start: s.start_time, end: s.end_time, termStart: t.start_date, termEnd: t.end_date, title: `${c.code} ${c.title} (Sec ${s.section_no})`, location: s.room_id ? S.ix.room.get(s.room_id)?.name : s.online_link, description: STATUS[s.status].label }; }));
  });
}

function yearView(App, ay, terms, mySecs, provisionalAll) {
  const S = App.S; const fid = S.me.faculty_id;
  const loads = terms.map(t => ({ t, L: loadOf(S, fid, t.id) }));
  return `<section class="panel"><h2>Year-total load · ${esc(ay.label)}</h2>
    <div class="table-wrap"><table class="data"><thead><tr><th scope="col">Term</th><th scope="col">Courses (UG + PG)</th><th scope="col">Limit</th><th scope="col">Duty course-equivalents</th><th scope="col">Total workload</th><th scope="col">Leave / release</th></tr></thead>
    <tbody>${loads.map(({ t, L }) => `<tr class="${L.over ? 'row-red' : L.high ? 'row-amber' : ''}"><th scope="row">${esc(t.name)}</th><td>${L.count} <span class="small muted">(UG ${L.ug}, PG ${L.pg})</span></td><td>${L.limit}${L.released ? ` <span class="small">(${L.released} released)</span>` : ''}</td>
      <td>${L.duty.credit}${L.duty.unset ? ' <span class="small muted">(weightings not yet set)</span>' : ''}</td><td><b>${L.total}</b>${L.threshold != null && L.threshold !== '' ? ` / ${L.threshold}` : ''}${L.over ? ' <span class="flag flag-red">Over limit</span>' : ''}${L.high ? ' <span class="flag flag-amber">High total workload</span>' : ''}</td>
      <td>${L.onLeave ? 'On leave' : L.released ? 'Partial release' : '-'}</td></tr>`).join('')}
    <tr class="total-row"><th scope="row">Year</th><td>${loads.reduce((a, x) => a + x.L.count, 0)}</td><td></td><td>${Math.round(loads.reduce((a, x) => a + x.L.duty.credit, 0) * 100) / 100}</td><td><b>${Math.round(loads.reduce((a, x) => a + x.L.total, 0) * 100) / 100}</b></td><td></td></tr></tbody></table></div></section>
    ${terms.map(t => {
      const secs = mySecs.filter(s => s.term_id === t.id);
      return `<section class="panel"><h2>${esc(t.name)} <span class="small muted">${fmtDate(t.start_date)} to ${fmtDate(t.end_date)}</span></h2>
      ${secs.length ? `<ul class="sub-list">${secs.map(s => courseCard(App, s, provisionalAll)).join('')}</ul>` : '<p class="muted">No teaching assigned.</p>'}</section>`;
    }).join('')}`;
}

function courseCard(App, s) {
  const S = App.S; const c = courseOf(S, s);
  const contract = S.contracts.find(x => (x.section_ids || []).includes(s.id));
  const prov = s.status !== 'published';
  const q = S.queries.filter(x => x.target_id === s.id);
  const canRespond = ['sent', 'queried', 'acknowledged'].includes(s.status);
  return `<li class="sub-card">
    <div class="sub-top"><div><span class="code">${esc(c.code)}</span> <span class="lvl lvl-${c.level}">${c.level}</span> <b>${esc(c.title)}</b> <span class="small">Sec ${esc(s.section_no)}</span></div>
      <div>${prov ? '<span class="flag flag-blue">Provisional</span> ' : ''}${statusBadge(s.status)}</div></div>
    <dl class="sub-meta">
      <div><dt>Mode</dt><dd>${MODE[c.delivery_mode]}</dd></div><div><dt>Day / time</dt><dd>${s.day ? `${s.day} ${s.start_time}-${s.end_time}` : 'Not set yet'}</dd></div>
      <div><dt>Room / link</dt><dd>${s.room_id ? esc(S.ix.room.get(s.room_id)?.name) : s.online_link ? `<a href="${esc(s.online_link)}" rel="noopener">Online class link</a>` : 'Not set yet'}</dd></div>
      <div><dt>Enrolment / cap</dt><dd>${s.actual_enrolment ?? '-'} / ${s.cap ?? '-'}</dd></div><div><dt>Credits</dt><dd>${c.credits}</dd></div>
    </dl>
    ${tracker(s, { adjunct: !!contract, contract })}
    ${s.status === 'pending_override' ? '<p class="small">This assignment is above the course limit and is waiting for the Director\'s decision.</p>' : ''}
    ${q.map(x => `<p class="small quote">Your query: “${esc(x.body)}”${x.response ? ` · Reply: “${esc(x.response)}”` : ' · awaiting reply'}</p>`).join('')}
    ${canRespond ? `<div class="sub-actions">${s.status !== 'acknowledged' ? `<button class="btn btn-sm btn-primary" data-ack="${s.id}">Acknowledge</button>` : '<span class="small">You acknowledged this.</span>'}<button class="btn btn-sm" data-query="${s.id}">Query</button></div>` : ''}
  </li>`;
}

function dutiesView(App, ay) {
  const S = App.S; const fid = S.me.faculty_id;
  const term = S.terms.filter(t => t.academic_year_id === ay.id && t.end_date >= today())[0] || S.terms.find(t => t.academic_year_id === ay.id);
  const D = dutiesFor(S, fid, term.id);
  const sup = S.supervision.filter(s => s.faculty_id === fid && ['active', 'writing_up'].includes(s.student_status));
  const duties = S.duties.filter(d => d.faculty_id === fid && d.academic_year_id === ay.id);
  const w = rec => D.items.find(i => i.rec.id === rec.id)?.w;
  return `<section class="panel"><h2>Supervision</h2>${sup.length ? `<div class="table-wrap"><table class="data"><thead><tr><th scope="col">Student ID</th><th scope="col">Level</th><th scope="col">Role</th><th scope="col">Status</th><th scope="col">Expected completion</th><th scope="col">Course-equivalent</th><th scope="col"><span class="sr-only">Query</span></th></tr></thead>
    <tbody>${sup.map(s => `<tr><td>${esc(s.student_ref)}</td><td>${esc(s.level)}</td><td>${s.role === 'main' ? 'Main supervisor' : 'Co-supervisor'}</td><td>${esc(s.student_status.replace('_', ' '))}</td><td>${fmtDate(s.expected_completion)}</td><td>${w(s) ?? '<span class="muted">Not set</span>'}</td><td><button class="btn btn-sm btn-ghost" data-qrec="supervision:${s.id}">Query</button></td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">No supervision recorded.</p>'}</section>
    <section class="panel"><h2>Coordination, committee and other roles · ${esc(ay.label)}</h2>${duties.length ? `<ul class="stack">${duties.map(d => `<li><b>${esc(d.title)}</b> · ${esc(S.duty_types.find(t => t.code === d.duty_type)?.label || '')} · ${d.term_id ? esc(termLabel(S, d.term_id)) : 'Whole year'} · ${d.status === 'approved' ? `credit ${w(d) ?? 'not set'}` : 'awaiting Director approval'} <button class="btn btn-sm btn-ghost" data-qrec="duties:${d.id}">Query</button></li>`).join('')}</ul>` : '<p class="muted">No roles recorded.</p>'}
    <p class="small">Duty credit this term: <b>${D.credit}</b> course-equivalents${D.unset ? ' (the Director has not set every weighting yet)' : ''}.</p></section>`;
}

function leaveView(App) {
  const S = App.S; const fid = S.me.faculty_id;
  const list = S.leave.filter(l => l.faculty_id === fid && l.end_date >= today()).sort((a, b) => a.start_date.localeCompare(b.start_date));
  return `<section class="panel"><h2>Approved leave and release</h2>${list.length ? `<ul class="stack">${list.map(l => { const p = S.ix.leavePriv.get(l.id); return `<li><b>${esc(LEAVE_TYPE[p?.leave_type] || 'Leave')}</b> · ${l.is_full ? 'Full leave' : `Partial release: ${l.courses_released} course${l.courses_released === 1 ? '' : 's'}`} · ${fmtDate(l.start_date)} to ${fmtDate(l.end_date)} · ${l.status === 'approved' ? `approved ${fmtDate(l.approval_date)}` : 'awaiting approval'}
    ${p?.reason ? `<br><span class="small">${esc(p.reason)}</span>` : ''}${p?.document ? `<br><span class="small">Document: ${esc(p.document)}</span>` : ''} <button class="btn btn-sm btn-ghost" data-qrec="leave:${l.id}">Query</button></li>`; }).join('')}</ul>` : '<p class="muted">No current or upcoming leave.</p>'}
    <p class="small muted">Past leave is in My history.</p></section>`;
}

function historyView(App, mySecs) {
  const S = App.S; const fid = S.me.faculty_id;
  const past = mySecs.filter(s => !isActiveTerm(S, s.term_id)).sort((a, b) => b.term_id.localeCompare(a.term_id));
  const pastLeave = S.leave.filter(l => l.faculty_id === fid && l.end_date < today());
  const years = [...new Set(past.map(s => S.ix.term.get(s.term_id).academic_year_id))];
  return `<p class="muted small">Read-only archive of past academic years.</p>${years.length ? years.map(y => `<section class="panel"><h2>${esc(S.ix.year.get(y).label)}</h2><div class="table-wrap"><table class="data"><thead><tr><th scope="col">Term</th><th scope="col">Course</th><th scope="col">Level</th><th scope="col">Enrolment / cap</th></tr></thead>
    <tbody>${past.filter(s => S.ix.term.get(s.term_id).academic_year_id === y).map(s => `<tr><td>${esc(termLabel(S, s.term_id))}</td><td>${esc(courseOf(S, s).code)} ${esc(courseOf(S, s).title)}</td><td>${courseOf(S, s).level}</td><td>${s.actual_enrolment ?? '-'} / ${s.cap ?? '-'}</td></tr>`).join('')}</tbody></table></div></section>`).join('') : emptyState('No past teaching on record.')}
    ${pastLeave.length ? `<section class="panel"><h2>Past leave</h2><ul class="stack">${pastLeave.map(l => `<li>${esc(LEAVE_TYPE[S.ix.leavePriv.get(l.id)?.leave_type] || 'Leave')} · ${fmtDate(l.start_date)} to ${fmtDate(l.end_date)}</li>`).join('')}</ul></section>` : ''}`;
}
