// Coordinator Dashboard: own programme(s) only. Intake form, My Submissions with progress tracker,
// summary counts, flags, comment thread, Request Change, exports. Never shows other loads, leave reasons or contracts.
import { esc, $, on, toast, modal, opt, field, kpi, tracker, statusBadge, flagChips, emptyState, confirmBox } from '../ui.js';
import { courseOf, facName, termLabel, sectionFlags, MODE, STATUS, today, currentAY, nextAY, fmtDateTime, isActiveTerm } from '../rules.js';
import { commentsHtml, sectionCols } from './board.js';
import { exportCSV, exportXLSX, exportPDF } from '../export.js';

export function render(App, el) {
  const S = App.S;
  const myProgIds = S.programme_coordinators.filter(p => p.user_id === S.me.id).map(p => p.programme_id);
  const progs = S.programmes.filter(p => myProgIds.includes(p.id));
  const st = App.state.coord || (App.state.coord = { tab: 'year', prog: '' });
  const ay = currentAY(S), ny = nextAY(S);
  const inProg = s => myProgIds.includes(courseOf(S, s).programme_id) && (!st.prog || courseOf(S, s).programme_id === st.prog);
  const mine = S.sections.filter(s => inProg(s) && s.status !== 'withdrawn' && isActiveTerm(S, s.term_id));
  const yearOf = s => S.ix.term.get(s.term_id).academic_year_id;
  const thisYear = mine.filter(s => yearOf(s) === ay.id);
  const nextYear = ny ? mine.filter(s => yearOf(s) === ny.id) : [];
  const list = st.tab === 'next' ? nextYear : thisYear;
  const flagsOf = s => sectionFlags(S, s, { coordinator: true });
  const count = f => list.filter(f).length;
  const contractStage = s => (S.contractStages || []).find(c => c.section_id === s.id) || S.contracts.find(c => (c.section_ids || []).includes(s.id));

  el.innerHTML = `
  <div class="toolbar">
    <label class="inline-field"><span>Programme</span><select id="cp"><option value="">All my programmes</option>${progs.map(p => opt(p.id, p.name, st.prog)).join('')}</select></label>
    <div class="toolbar-end"><button class="btn btn-primary" id="new-req">Request a section</button>
      <button class="btn" data-x="csv">CSV</button><button class="btn" data-x="xlsx">Excel</button><button class="btn" data-x="pdf">PDF</button></div>
  </div>
  <p class="muted small">You see only courses in ${progs.map(p => esc(p.code)).join(', ')}. Lecturer names are shown; their wider load, leave and contracts are private.</p>
  <div class="tabs big" role="tablist">
    <button role="tab" class="tab" data-ct="year" aria-selected="${st.tab === 'year'}">This year · ${esc(ay.label)}</button>
    ${nextYear.length ? `<button role="tab" class="tab" data-ct="next" aria-selected="${st.tab === 'next'}">Upcoming year · ${esc(ny.label)}</button>` : ''}
  </div>
  <div class="kpis">
    ${kpi('Submitted', list.length)}${kpi('Staffed', count(s => s.faculty_id), 'blue')}${kpi('Unstaffed', count(s => !s.faculty_id), count(s => !s.faculty_id) ? 'red' : '')}
    ${kpi('Awaiting faculty acknowledgement', count(s => s.status === 'sent'))}${kpi('Awaiting contract', count(s => { const c = contractStage(s); return c && c.status !== 'signed'; }))}
    ${kpi('Awaiting Director override', count(s => s.status === 'pending_override'), 'amber')}${kpi('Needs reassignment', count(s => s.needs_reassignment), 'red')}${kpi('Published', count(s => s.status === 'published'), 'blue')}
  </div>
  ${flagPanel(S, list, flagsOf)}
  <section class="panel"><h2>My Submissions</h2>
    ${list.length ? groupByTerm(S, list).map(([tid, secs]) => `<h3 class="h3">${esc(termLabel(S, tid))}${st.tab === 'next' ? ' <span class="flag flag-blue">Provisional until published</span>' : ''}</h3>
      <ul class="sub-list">${secs.map(s => subCard(App, s, flagsOf(s), contractStage(s))).join('')}</ul>`).join('') : emptyState('No submissions for this year yet. Use "Request a section".')}
  </section>`;

  $('#cp', el).onchange = e => { st.prog = e.target.value; render(App, el); };
  on(el, 'click', '[data-ct]', (e, b) => { st.tab = b.dataset.ct; render(App, el); });
  $('#new-req', el).onclick = () => requestDialog(App, null, progs);
  on(el, 'click', '[data-editreq]', (e, b) => requestDialog(App, S.ix.sec.get(b.dataset.editreq), progs));
  on(el, 'click', '[data-withdraw]', async (e, b) => {
    const s = S.ix.sec.get(b.dataset.withdraw);
    if (!await confirmBox('Withdraw request?', `Withdraw ${courseOf(S, s).code} Section ${s.section_no}? The scheduler will no longer see it.`, 'Withdraw', true)) return;
    try { await App.be.saveSection({ ...s, status: 'withdrawn' }); toast('Request withdrawn.'); App.refresh(); } catch (er) { toast(er.message, 'error'); }
  });
  on(el, 'click', '[data-thread]', (e, b) => threadDialog(App, S.ix.sec.get(b.dataset.thread), b.dataset.kind));
  on(el, 'click', '[data-x]', (e, b) => {
    const cols = sectionCols(S, { coordinator: true }); const name = 'programme-schedule-' + (st.tab === 'next' ? ny.id : ay.id);
    if (b.dataset.x === 'csv') exportCSV(name, cols, list); else if (b.dataset.x === 'xlsx') exportXLSX(name, cols, list, 'Schedule');
    else exportPDF('Programme schedule', cols, list, progs.map(p => p.name).join(', '));
  });
}

function groupByTerm(S, list) {
  const m = new Map();
  for (const s of list.sort((a, b) => S.ix.term.get(a.term_id).start_date.localeCompare(S.ix.term.get(b.term_id).start_date) || courseOf(S, a).code.localeCompare(courseOf(S, b).code))) {
    if (!m.has(s.term_id)) m.set(s.term_id, []); m.get(s.term_id).push(s);
  }
  return [...m.entries()];
}

function flagPanel(S, list, flagsOf) {
  const items = list.map(s => ({ s, f: flagsOf(s).filter(f => ['unstaffed', 'enrol_over', 'enrol_low', 'queried', 'reassign', 'override'].includes(f.code)) })).filter(x => x.f.length);
  if (!items.length) return '';
  return `<section class="panel panel-flags" aria-labelledby="cf-h"><h2 id="cf-h">Needs your attention</h2><ul class="stack">${items.map(({ s, f }) => `<li><b>${esc(courseOf(S, s).code)} ${esc(s.section_no)}</b> · ${esc(termLabel(S, s.term_id))} ${flagChips(f)}</li>`).join('')}</ul></section>`;
}

function subCard(App, s, flags, contract) {
  const S = App.S; const c = courseOf(S, s);
  const n = S.comments.filter(x => x.section_id === s.id).length;
  const adjunct = !!contract;
  const prov = s.status !== 'published';
  return `<li class="sub-card">
    <div class="sub-top"><div><span class="code">${esc(c.code)}</span> <span class="small">Sec ${esc(s.section_no)}</span> <b>${esc(c.title)}</b></div>${statusBadge(s.status)}</div>
    <dl class="sub-meta">
      <div><dt>Lecturer</dt><dd>${s.faculty_id ? esc(facName(S, s.faculty_id)) : '<span class="unstaffed">Unstaffed</span>'}${s.suggested_faculty_id && !s.faculty_id ? `<span class="small muted"> (you suggested ${esc(facName(S, s.suggested_faculty_id))})</span>` : ''}</dd></div>
      <div><dt>Mode</dt><dd>${MODE[c.delivery_mode]}</dd></div>
      <div><dt>Day / time</dt><dd>${s.day ? `${s.day} ${s.start_time}-${s.end_time}` : 'Not set'}</dd></div>
      <div><dt>Room / link</dt><dd>${s.room_id ? esc(S.ix.room.get(s.room_id)?.name) : s.online_link ? `<a href="${esc(s.online_link)}" rel="noopener">Online link</a>` : 'Not set'}</dd></div>
      <div><dt>Enrolment</dt><dd>${s.actual_enrolment ?? '-'} / ${s.cap ?? '-'}${s.actual_enrolment == null && s.expected_enrolment != null ? ` <span class="small muted">(expected ${s.expected_enrolment})</span>` : ''}</dd></div>
      <div><dt>Submitted</dt><dd>${fmtDateTime(s.submitted_at)}</dd></div>
    </dl>
    ${tracker(s, { adjunct, contract })}
    ${flags.length ? `<div class="sub-flags">${flagChips(flags)}</div>` : ''}
    <div class="sub-actions">
      ${s.status === 'requested' ? `<button class="btn btn-sm" data-editreq="${s.id}">Edit request</button><button class="btn btn-sm btn-ghost" data-withdraw="${s.id}">Withdraw</button>`
      : `<button class="btn btn-sm" data-thread="${s.id}" data-kind="change_request">Request change</button>`}
      <button class="btn btn-sm btn-ghost" data-thread="${s.id}" data-kind="comment">Messages${n ? ` (${n})` : ''}</button>
    </div></li>`;
}

async function threadDialog(App, s, kind) {
  const S = App.S; const c = courseOf(S, s);
  const comments = S.comments.filter(x => x.section_id === s.id).sort((a, b) => a.at.localeCompare(b.at));
  const r = await modal({
    title: `${kind === 'change_request' ? 'Request change' : 'Messages'}: ${c.code} Section ${s.section_no}`, wide: true,
    body: `${kind === 'change_request' ? '<p class="small">This request has already been drafted by the Scheduler, so changes go through them. Describe what should change.</p>' : ''}
      ${commentsHtml(S, comments)}${field(kind === 'change_request' ? 'What should change?' : 'Message to the scheduler', '<textarea name="body" rows="3" required></textarea>')}`,
    actions: [{ label: 'Cancel', value: 'cancel', noValidate: true }, { label: kind === 'change_request' ? 'Send change request' : 'Send', value: 'send', primary: true }],
  });
  if (r.value !== 'send' || !r.data.body.trim()) return;
  await App.be.addComment(s.id, kind, r.data.body.trim()); toast('Sent to the scheduler.'); App.refresh();
}

async function requestDialog(App, s, progs) {
  const S = App.S;
  const courses = S.courses.filter(c => progs.some(p => p.id === c.programme_id)).sort((a, b) => a.code.localeCompare(b.code));
  const terms = App.activeTerms().filter(t => t.start_date > today());
  const tSel = s ? s.term_id : terms[0]?.id;
  const facOptions = tid => (S.facultyNames || S.faculty).slice().sort((a, b) => a.full_name.localeCompare(b.full_name)).map(f => {
    const un = S.unavailable?.[tid]?.has(f.id);
    return `<option value="${f.id}" ${s?.suggested_faculty_id === f.id ? 'selected' : ''} ${un ? 'disabled' : ''}>${esc(f.full_name)}${un ? ' · Unavailable' : ''}</option>`;
  }).join('');
  const r = await modal({
    title: s ? 'Edit teaching request' : 'Request a section', wide: true,
    body: `<div class="grid2">
      ${field('Course', `<select name="course_id" required>${courses.map(c => opt(c.id, `${c.code} ${c.title} (${MODE[c.delivery_mode]})`, s?.course_id)).join('')}</select>`)}
      ${field('Term', `<select name="term_id" id="rq-term" required>${terms.map(t => opt(t.id, termLabel(S, t.id), tSel)).join('')}</select>`)}
      ${field('Section', `<input name="section_no" required maxlength="4" value="${esc(s?.section_no || 'A')}">`)}
      ${field('Suggested lecturer (optional)', `<select name="suggested_faculty_id" id="rq-fac"><option value="">No suggestion</option>${facOptions(tSel)}</select>`, 'Lecturers on leave show as Unavailable.')}
      ${field('Expected enrolment', `<input type="number" min="0" name="expected_enrolment" value="${esc(s?.expected_enrolment ?? '')}">`)}
      ${field('Cap', `<input type="number" min="0" name="cap" value="${esc(s?.cap ?? '')}">`)}
      ${field('Preferred day', `<select name="day"><option value="">No preference</option>${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(d => opt(d, d, s?.day)).join('')}</select>`)}
      ${field('Preferred start time', `<input type="time" name="start_time" value="${esc(s?.start_time || '')}">`)}
      ${field('Notes for the scheduler', `<textarea name="notes" rows="2">${esc(s?.notes || '')}</textarea>`)}
    </div>`,
    actions: [{ label: 'Cancel', value: 'cancel', noValidate: true }, { label: s ? 'Save request' : 'Submit request', value: 'go', primary: true }],
    onOpen: api => { const t = api.form.querySelector('#rq-term'); t.onchange = () => { api.form.querySelector('#rq-fac').innerHTML = '<option value="">No suggestion</option>' + facOptions(t.value); }; },
  });
  if (r.value !== 'go') return;
  const d = r.data;
  const lvl = S.ix.course.get(d.course_id).level;
  const start = d.start_time || null;
  const row = {
    ...(s ? { id: s.id } : {}), course_id: d.course_id, term_id: d.term_id, section_no: d.section_no.trim().toUpperCase(),
    faculty_id: null, suggested_faculty_id: d.suggested_faculty_id || null, status: 'requested',
    expected_enrolment: d.expected_enrolment === '' ? null : +d.expected_enrolment, cap: d.cap === '' ? null : +d.cap,
    day: d.day || null, start_time: start, end_time: start ? addHours(start, lvl === 'PG' ? 3 : 2) : null, notes: d.notes, room_id: null, online_link: null,
  };
  if (!s && S.sections.some(x => x.course_id === row.course_id && x.term_id === row.term_id && x.section_no === row.section_no && x.status !== 'withdrawn')) { toast('That section has already been requested for this term.', 'error'); return; }
  try { await App.be.saveSection(row); toast(s ? 'Request updated.' : 'Request submitted to the scheduler.'); App.refresh(); } catch (e) { toast(e.message, 'error'); }
}
const addHours = (t, h) => { const [a, b] = t.split(':').map(Number); return `${String(a + h).padStart(2, '0')}:${String(b).padStart(2, '0')}`; };
