// Coordinator Dashboard. Two scopes, switchable at the top:
//  - My programmes: intake form, My Submissions with progress tracker, flags, messages, Request Change,
//    and the workload of every lecturer teaching in my programmes, counted across UG and PG.
//  - All programmes (UG + PG): the whole schedule of both levels, read-only outside my programmes,
//    so UG and PG coordinators see the same picture of who is teaching what.
// Coordinators can ask the Director to approve an over-limit assignment in their programme, and write
// coordination notes about a shared lecturer that reach the other programmes' coordinators and the schedulers.
// Leave reasons, contract terms and other people's personal records stay private.
import { esc, $, on, toast, modal, opt, field, kpi, tracker, statusBadge, flagChips, emptyState, confirmBox, paged, pager } from '../ui.js';
import { courseOf, facName, termLabel, sectionFlags, MODE, STATUS, ROLE_TYPE, today, currentAY, nextAY, fmtDateTime, isActiveTerm, loadOf, levelOf } from '../rules.js';
import { commentsHtml, sectionCols } from './board.js';
import { exportCSV, exportXLSX, exportPDF } from '../export.js';

export function render(App, el) {
  const st = App.state.coord || (App.state.coord = { tab: 'year', prog: '', scope: 'mine', lvl: '', q: '', page: 1 });
  el.innerHTML = `<div class="scope-switch" role="group" aria-label="What to show">
      <button class="seg-btn" data-scope="mine" aria-pressed="${st.scope === 'mine'}">My programmes</button>
      <button class="seg-btn" data-scope="all" aria-pressed="${st.scope === 'all'}">All programmes <span class="small">(UG + PG)</span></button>
    </div><div id="coord-body"></div>`;
  on(el, 'click', '[data-scope]', (e, b) => { st.scope = b.dataset.scope; st.page = 1; App.render(); $(`[data-scope="${st.scope}"]`)?.focus(); });
  const body = $('#coord-body', el);
  if (st.scope === 'all') allProgrammes(App, body); else mine(App, body);
}

// Lecturers teaching (or suggested) in my programmes in a term, with their full load across both levels.
export function myLecturers(S, termId) {
  const myProgIds = S.programme_coordinators.filter(p => p.user_id === S.me.id).map(p => p.programme_id);
  const ids = new Set(S.sections.filter(s => s.term_id === termId && s.status !== 'withdrawn' && myProgIds.includes(courseOf(S, s).programme_id))
    .flatMap(s => [s.faculty_id, s.suggested_faculty_id]).filter(id => id && S.ix.fac.has(id)));
  return [...ids].map(id => ({ f: S.ix.fac.get(id), L: loadOf(S, id, termId) }))
    .sort((a, b) => (b.L.over - a.L.over) || (b.L.high - a.L.high) || a.f.full_name.localeCompare(b.f.full_name));
}

function mine(App, el) {
  const S = App.S;
  const myProgIds = S.programme_coordinators.filter(p => p.user_id === S.me.id).map(p => p.programme_id);
  const progs = S.programmes.filter(p => myProgIds.includes(p.id));
  const st = App.state.coord;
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
  const overCount = myLecturers(S, App.term).filter(x => x.L.over).length;

  el.innerHTML = `
  <div class="toolbar">
    <label class="inline-field"><span>Programme</span><select id="cp"><option value="">All my programmes</option>${progs.map(p => opt(p.id, p.name, st.prog)).join('')}</select></label>
    <div class="toolbar-end"><button class="btn btn-primary" id="new-req">Request a section</button>
      <button class="btn" data-x="csv">CSV</button><button class="btn" data-x="xlsx">Excel</button><button class="btn" data-x="pdf">PDF</button></div>
  </div>
  <p class="muted small">You coordinate ${progs.map(p => `${esc(p.code)} (${esc(p.level)})`).join(', ')}. Switch to <b>All programmes</b> to see both levels. Leave reasons and contract terms stay private.</p>
  <div class="tabs big" role="tablist">
    <button role="tab" class="tab" data-ct="year" aria-selected="${st.tab === 'year'}">This year · ${esc(ay.label)}</button>
    ${nextYear.length ? `<button role="tab" class="tab" data-ct="next" aria-selected="${st.tab === 'next'}">Upcoming year · ${esc(ny.label)}</button>` : ''}
    <button role="tab" class="tab" data-ct="load" aria-selected="${st.tab === 'load'}">Lecturer workload${overCount ? ` <span class="tab-n tab-n-red">${overCount}</span>` : ''}</button>
  </div>
  ${st.tab === 'load' ? '<div id="wl"></div>' : `
  <div class="kpis">
    ${kpi('Submitted', list.length)}${kpi('Staffed', count(s => s.faculty_id), 'blue')}${kpi('Unstaffed', count(s => !s.faculty_id), count(s => !s.faculty_id) ? 'red' : '')}
    ${kpi('Awaiting faculty acknowledgement', count(s => s.status === 'sent'))}${kpi('Awaiting contract', count(s => { const c = contractStage(s); return c && c.status !== 'signed'; }))}
    ${kpi('Awaiting Director override', count(s => s.status === 'pending_override'), 'amber')}${kpi('Needs reassignment', count(s => s.needs_reassignment), 'red')}${kpi('Published', count(s => s.status === 'published'), 'blue')}
  </div>
  ${flagPanel(S, list, flagsOf)}
  <section class="panel"><h2>My Submissions</h2>
    ${list.length ? groupByTerm(S, list).map(([tid, secs]) => `<h3 class="h3">${esc(termLabel(S, tid))}${st.tab === 'next' ? ' <span class="flag flag-blue">Provisional until published</span>' : ''}</h3>
      <ul class="sub-list">${secs.map(s => subCard(App, s, flagsOf(s), contractStage(s))).join('')}</ul>`).join('') : emptyState('No submissions for this year yet. Use "Request a section".')}
  </section>`}`;
  if (st.tab === 'load') workload(App, $('#wl', el));
  bindOverrideButtons(App, el);

  $('#cp', el).onchange = e => { st.prog = e.target.value; App.render(); };
  on(el, 'click', '[data-ct]', (e, b) => { st.tab = b.dataset.ct; App.render(); $(`[data-ct="${st.tab}"]`)?.focus(); });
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
    ${overrideLine(S, s)}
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
      ${field('Suggested lecturer (optional)', `<select name="suggested_faculty_id" id="rq-fac"><option value="">No suggestion</option>${facOptions(tSel)}</select>`, 'Lecturers on leave show as Unavailable.')}<p class="small" id="rq-load" aria-live="polite"></p>
      ${field('Expected enrolment', `<input type="number" min="0" name="expected_enrolment" value="${esc(s?.expected_enrolment ?? '')}">`)}
      ${field('Cap', `<input type="number" min="0" name="cap" value="${esc(s?.cap ?? '')}">`)}
      ${field('Preferred day', `<select name="day"><option value="">No preference</option>${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(d => opt(d, d, s?.day)).join('')}</select>`)}
      ${field('Preferred start time', `<input type="time" name="start_time" value="${esc(s?.start_time || '')}">`)}
      ${field('Notes for the scheduler', `<textarea name="notes" rows="2">${esc(s?.notes || '')}</textarea>`)}
    </div>`,
    actions: [{ label: 'Cancel', value: 'cancel', noValidate: true }, { label: s ? 'Save request' : 'Submit request', value: 'go', primary: true }],
    onOpen: api => {
      const t = api.form.querySelector('#rq-term'), fs = api.form.querySelector('#rq-fac'), out = api.form.querySelector('#rq-load');
      // If the suggested lecturer already teaches in my programmes, show their load across UG + PG.
      const hint = () => {
        const fid = fs.value; out.innerHTML = '';
        if (!fid || !S.ix.fac.has(fid)) return;
        const L = loadOf(S, fid, t.value);
        out.innerHTML = L.count >= L.limit
          ? `<span class="flag flag-red"><span class="flag-dot" aria-hidden="true"></span>Already at ${L.count} of ${L.limit} courses (UG ${L.ug}, PG ${L.pg})</span> One more needs the Director's approval: once the Scheduler places it, you can send the request.`
          : `${esc(facName(S, fid))} has ${L.count} of ${L.limit} courses this term (UG ${L.ug}, PG ${L.pg}).`;
      };
      t.onchange = () => { fs.innerHTML = '<option value="">No suggestion</option>' + facOptions(t.value); hint(); };
      fs.onchange = hint; hint();
    },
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

// ---------------------------------------------------------------- Director override (coordinator side)
// A section is "over limit" once the Scheduler has placed it in Pending Director Override. If no live request
// exists yet, the coordinator can send one. If the Director asked for more information, they can answer.
function liveOverride(S, s) { const o = s.override_id ? S.ix.override.get(s.override_id) : null; return o && o.status !== 'declined' ? o : null; }
function canRequest(S, s) { return s.status === 'pending_override' && s.faculty_id && !liveOverride(S, s); }
function overrideLine(S, s) {
  const o = s.override_id ? S.ix.override.get(s.override_id) : null;
  if (canRequest(S, s)) return `<div class="ovr-line ovr-need"><span><b>Over the course limit.</b> No request has gone to the Director yet.</span><button class="btn btn-sm btn-primary" data-cov="${s.id}">Request Director approval</button></div>`;
  if (!o) return '';
  const lab = { pending: 'Waiting for the Director', approved: 'Approved by the Director', declined: 'Declined by the Director', more_info: 'Director asked for more information' }[o.status];
  return `<div class="ovr-line ovr-${o.status}"><span><b>Override:</b> ${esc(lab)}${o.director_comment ? ` · “${esc(o.director_comment)}”` : ''} <span class="small muted">(${o.course_count} courses, limit ${o.course_limit}; asked by ${esc(S.ix.user.get(o.requested_by)?.full_name || 'scheduler')})</span></span>
    ${o.status === 'more_info' ? `<button class="btn btn-sm" data-cmi="${o.id}">Add information</button>` : ''}</div>`;
}
function bindOverrideButtons(App, el) {
  on(el, 'click', '[data-cov]', (e, b) => coordOverrideDialog(App, App.S.ix.sec.get(b.dataset.cov)));
  on(el, 'click', '[data-cmi]', async (e, b) => {
    const o = App.S.ix.override.get(b.dataset.cmi);
    const r = await modal({ title: 'Add information for the Director', body: `<p class="quote">Director asked: “${esc(o.director_comment || '')}”</p>${field('Updated reason', `<textarea name="reason" rows="4" required>${esc(o.reason)}</textarea>`)}`,
      actions: [{ label: 'Cancel', value: 'cancel', noValidate: true }, { label: 'Send back to Director', value: 'send', primary: true }] });
    if (r.value !== 'send' || !r.data.reason.trim()) return;
    try { await App.be.updateOverrideReason(o.id, r.data.reason.trim()); toast('Sent back to the Director.'); App.refresh(); } catch (er) { toast(er.message, 'error'); }
  });
}
function loadLine(S, fid, termId) {
  const L = loadOf(S, fid, termId);
  return `<div class="load-mini ${L.over ? 'is-red' : L.high ? 'is-amber' : ''}"><b>${esc(facName(S, fid))}</b> · ${esc(termLabel(S, termId))}:
    ${L.count} of ${L.limit} courses (UG ${L.ug}, PG ${L.pg})${L.released ? `, partial release of ${L.released}` : ''} ·
    duties ${L.duty.unset ? 'weightings not set' : L.duty.credit + ' course-equivalents'} · total ${L.total}</div>`;
}
async function coordOverrideDialog(App, s) {
  const S = App.S; const c = courseOf(S, s);
  const r = await modal({
    title: 'Request Director approval', wide: true,
    body: `<p><b>${esc(c.code)} Section ${esc(s.section_no)}</b> · ${esc(c.title)} · ${esc(termLabel(S, s.term_id))}</p>
      ${loadLine(S, s.faculty_id, s.term_id)}
      <p class="small">The Director decides. The ${esc(c.level)} Scheduler and the other coordinators of this lecturer are told you asked.</p>
      ${field('Nature of the additional role', `<select name="role_type" required><option value="">Choose…</option>${Object.entries(ROLE_TYPE).map(([k, v]) => opt(k, v, '')).join('')}</select>`)}
      ${field('Why this lecturer is needed (required)', '<textarea name="reason" rows="4" required></textarea>', 'For example: specialist expertise, no one else available, or temporary cover.')}`,
    actions: [{ label: 'Cancel', value: 'cancel', noValidate: true }, { label: 'Send to Director', value: 'send', primary: true }],
    onOpen: api => api.setValidator((v, f) => (!f.role_type.value ? 'Choose the nature of the additional role.' : !f.reason.value.trim() ? 'Give a reason.' : null)),
  });
  if (r.value !== 'send') return;
  try { await App.be.requestOverride(s.id, r.data.reason, r.data.role_type); toast('Request sent to the Director.'); App.refresh(); }
  catch (e) { toast(e.message, 'error'); }
}

// ---------------------------------------------------------------- Lecturer workload (my lecturers, both levels)
function workload(App, el) {
  const S = App.S; const term = App.term;
  const rows = myLecturers(S, term);
  const myProgIds = S.programme_coordinators.filter(p => p.user_id === S.me.id).map(p => p.programme_id);
  const coordIdsOf = progId => (S.coordLinks || S.programme_coordinators).filter(x => x.programme_id === progId && x.user_id !== S.me.id).map(x => x.user_id);
  const notesFor = fid => (S.coordination_notes || []).filter(n => n.faculty_id === fid && n.term_id === term);
  el.innerHTML = `<div class="toolbar">${App.termSelect('wl-term')}<p class="small muted toolbar-note">Everyone teaching or suggested in your programmes this term. Courses are counted across UG and PG together; the limit is ${S.settings.course_limit} per semester.</p></div>
    <div class="kpis">${kpi('Lecturers', rows.length)}${kpi('Over the limit', rows.filter(x => x.L.over).length, rows.some(x => x.L.over) ? 'red' : '')}
      ${kpi('High total workload', rows.filter(x => x.L.high).length, rows.some(x => x.L.high) ? 'amber' : '')}${kpi('Teach in both UG and PG', rows.filter(x => x.L.ug && x.L.pg).length, 'blue')}${kpi('On full leave', rows.filter(x => x.L.onLeave).length, rows.some(x => x.L.onLeave) ? 'grey' : '')}</div>
    ${rows.length ? `<ul class="wl-list">${rows.map(({ f, L }) => {
      const pct = Math.min(100, Math.round(L.count / Math.max(1, L.limit) * 100));
      const otherProgs = [...new Set(L.secs.map(s => courseOf(S, s).programme_id).filter(p => !myProgIds.includes(p)))];
      const n = notesFor(f.id).length;
      return `<li class="wl-card ${L.over ? 'is-red' : L.high ? 'is-amber' : ''}">
        <div class="wl-head"><h3>${esc(f.full_name)}</h3><span class="small muted">${esc({ full_time: 'Full-time', part_time: 'Part-time', adjunct: 'Adjunct' }[f.type] || '')}${f.department ? ' · ' + esc(f.department) : ''}</span>
          <span class="wl-flags">${L.over ? '<span class="flag flag-red"><span class="flag-dot" aria-hidden="true"></span>Over the limit</span>' : ''}${L.high ? '<span class="flag flag-amber"><span class="flag-dot" aria-hidden="true"></span>High total workload</span>' : ''}${L.onLeave ? '<span class="flag flag-grey"><span class="flag-dot" aria-hidden="true"></span>On leave: unavailable</span>' : ''}${L.released ? `<span class="flag flag-blue"><span class="flag-dot" aria-hidden="true"></span>Partial release: limit ${L.limit}</span>` : ''}</span></div>
        <div class="wl-meter" role="img" aria-label="${L.count} of ${L.limit} courses">
          <div class="wl-bar"><span class="wl-ug" style="width:${Math.round(L.ug / Math.max(1, L.limit, L.count) * 100)}%"></span><span class="wl-pg" style="width:${Math.round(L.pg / Math.max(1, L.limit, L.count) * 100)}%"></span>${L.count < L.limit ? '' : ''}</div>
          <span class="wl-num"><b>${L.count}</b> of ${L.limit} courses</span></div>
        <p class="small wl-sub"><span class="key key-ug"></span>UG ${L.ug} · <span class="key key-pg"></span>PG ${L.pg} · Supervision ${L.duty.sup.length} · Other duties ${L.duty.duties.length} · Total workload ${L.duty.unset ? `${L.count} courses + duties (weightings not set)` : L.total}${L.threshold != null && L.threshold !== '' ? ` (threshold ${L.threshold})` : ''}</p>
        <div class="table-wrap"><table class="data compact"><caption class="sr-only">Courses for ${esc(f.full_name)}</caption><thead><tr><th scope="col">Course</th><th scope="col">Programme</th><th scope="col">Status</th><th scope="col">When</th></tr></thead><tbody>
          ${L.secs.map(s => { const c = courseOf(S, s); const pg = S.ix.prog.get(c.programme_id); const yours = myProgIds.includes(c.programme_id);
            return `<tr class="${yours ? 'row-yours' : ''}"><td><span class="code">${esc(c.code)}</span> ${esc(s.section_no)} <span class="small">${esc(c.title)}</span></td><td>${esc(pg?.code || '')} <span class="small muted">${esc(c.level)}</span>${yours ? ' <span class="chip chip-role">Yours</span>' : ''}</td><td>${statusBadge(s.status)}</td><td class="small">${s.day ? `${s.day} ${s.start_time}` : 'Not set'}</td></tr>`; }).join('') || '<tr><td colspan="4" class="muted">No courses assigned this term.</td></tr>'}
        </tbody></table></div>
        ${L.secs.filter(s => myProgIds.includes(courseOf(S, s).programme_id)).map(s => overrideLine(S, s)).join('')}
        ${otherProgs.length ? `<div class="small also">Also teaching for: ${otherProgs.map(pid => { const pg = S.ix.prog.get(pid); const cs = coordIdsOf(pid); return `<span class="also-item"><b>${esc(pg?.code || '')}</b> (${esc(pg?.level || '')})${cs.map(uid => ` · ${esc(S.ix.user.get(uid)?.full_name || '')} <button class="btn btn-sm btn-ghost" data-dm="${uid}" data-dmfac="${f.id}">Message</button>`).join('')}</span>`; }).join('')}</div>` : ''}
        <div class="sub-actions"><button class="btn btn-sm" data-notes="${f.id}">${n ? `Coordinator notes (${n})` : 'Write a coordinator note'}</button></div>
      </li>`; }).join('')}</ul>` : emptyState('No lecturers are assigned to your programmes in this term yet.')}`;
  on(el, 'click', '[data-notes]', (e, b) => notesDialog(App, b.dataset.notes, term));
  bindDm(App, el);
}
// Jump to Messages with that coordinator, tagged with the lecturer.
function bindDm(App, el) {
  on(el, 'click', '[data-dm]', (e, b) => { App.state.msg = { with: b.dataset.dm, about: b.dataset.dmfac || '' }; App.go('messages'); });
}

async function notesDialog(App, fid, term) {
  const S = App.S;
  const notes = (S.coordination_notes || []).filter(n => n.faculty_id === fid && n.term_id === term).sort((a, b) => a.at.localeCompare(b.at));
  const L = loadOf(S, fid, term);
  const r = await modal({
    title: `Coordinator notes: ${facName(S, fid)}`, wide: true,
    body: `${loadLine(S, fid, term)}
      <p class="small">Notes go to every coordinator whose programmes this lecturer teaches in this term (UG and PG) and to the ${[...new Set(L.secs.map(s => levelOf(S, s)))].join(' and ') || ''} Scheduler${new Set(L.secs.map(s => levelOf(S, s))).size > 1 ? 's' : ''}.</p>
      ${notes.length ? `<ul class="thread">${notes.map(n => `<li><span class="small"><b>${esc(S.ix.user.get(n.author_user_id)?.full_name || 'Coordinator')}</b> · ${fmtDateTime(n.at)}</span><p>${esc(n.body)}</p></li>`).join('')}</ul>` : '<p class="muted small">No notes yet for this term.</p>'}
      ${field('New note', '<textarea name="body" rows="3" required></textarea>')}`,
    actions: [{ label: 'Close', value: 'cancel', noValidate: true }, { label: 'Send note', value: 'send', primary: true }],
    onOpen: api => api.setValidator((v, f) => (!f.body.value.trim() ? 'Write a note first.' : null)),
  });
  if (r.value !== 'send') return;
  try { await App.be.addCoordinationNote(fid, term, r.data.body); toast('Note sent to the other coordinators and the scheduler.'); App.refresh(); }
  catch (e) { toast(e.message, 'error'); }
}

// ---------------------------------------------------------------- All programmes (UG + PG), read-only outside mine
function allProgrammes(App, el) {
  const S = App.S; const st = App.state.coord; const term = App.term;
  const myProgIds = S.programme_coordinators.filter(p => p.user_id === S.me.id).map(p => p.programme_id);
  const mineIds = new Set(myLecturers(S, term).map(x => x.f.id));
  const q = st.q.trim().toLowerCase();
  const rows = S.sections.filter(s => s.term_id === term && s.status !== 'withdrawn').filter(s => {
    const c = courseOf(S, s);
    return (!st.lvl || c.level === st.lvl) && (!st.prog || c.programme_id === st.prog)
      && (!q || [c.code, c.title, s.faculty_id ? facName(S, s.faculty_id) : 'unstaffed'].some(v => (v || '').toLowerCase().includes(q)));
  }).sort((a, b) => {
    const ca = courseOf(S, a), cb = courseOf(S, b);
    return ca.level.localeCompare(cb.level) || (S.ix.prog.get(ca.programme_id)?.code || '').localeCompare(S.ix.prog.get(cb.programme_id)?.code || '') || ca.code.localeCompare(cb.code) || a.section_no.localeCompare(b.section_no);
  });
  const info = paged(rows, st.page, 60);
  const loadChip = fid => {
    if (!fid) return '';
    const n = (S.ix.secByTermFac.get(term + '|' + fid) || []).length, lim = limitOf(S, fid, term);
    return ` <span class="flag ${n > lim ? 'flag-red' : n === lim ? 'flag-amber' : 'flag-blue'}" title="Courses this term across UG and PG, against their limit"><span class="flag-dot" aria-hidden="true"></span>${n}/${lim}</span>`;
  };
  const all = S.sections.filter(s => s.term_id === term && s.status !== 'withdrawn');
  const cnt = lvl => all.filter(s => courseOf(S, s).level === lvl);
  st.allTab ||= 'schedule';
  const sub = `<div class="tabs big" role="tablist"><button role="tab" class="tab" data-at="schedule" aria-selected="${st.allTab === 'schedule'}">Schedule</button><button role="tab" class="tab" data-at="counts" aria-selected="${st.allTab === 'counts'}">Workload: every lecturer</button></div>`;
  if (st.allTab === 'counts') { allCounts(App, el, sub); return; }
  el.innerHTML = `${sub}<div class="toolbar">${App.termSelect('ap-term')}
      <label class="inline-field"><span>Level</span><select id="ap-lvl">${opt('', 'UG + PG', st.lvl)}${opt('UG', 'Undergraduate', st.lvl)}${opt('PG', 'Graduate', st.lvl)}</select></label>
      <label class="inline-field"><span>Programme</span><select id="ap-prog"><option value="">All programmes</option>${S.programmes.map(p => opt(p.id, `${p.code} · ${p.name}${myProgIds.includes(p.id) ? ' (yours)' : ''}`, st.prog)).join('')}</select></label>
      <label class="inline-field"><span>Search</span><input type="search" id="ap-q" value="${esc(st.q)}" placeholder="Course or lecturer"></label>
      <div class="toolbar-end"><button class="btn" data-ax="csv">CSV</button><button class="btn" data-ax="xlsx">Excel</button></div></div>
    <p class="small muted">The whole ${esc(termLabel(S, term))} schedule for both levels, so UG and PG coordinators work from the same picture. You can change only your own programmes; the count beside each lecturer is their courses this term across UG and PG, against their limit.</p>
    <div class="kpis">${kpi('UG sections', cnt('UG').length)}${kpi('PG sections', cnt('PG').length)}${kpi('Unstaffed', all.filter(s => !s.faculty_id).length, all.some(s => !s.faculty_id) ? 'red' : '')}${kpi('Awaiting Director override', all.filter(s => s.status === 'pending_override').length, 'amber')}${kpi('Your lecturers over the limit', [...mineIds].filter(id => loadOf(S, id, term).over).length, 'red')}</div>
    ${rows.length ? `<div class="table-wrap"><table class="data"><thead><tr><th scope="col">Level</th><th scope="col">Programme</th><th scope="col">Course</th><th scope="col">Lecturer</th><th scope="col">Status</th><th scope="col">Day / time</th></tr></thead><tbody>
      ${info.rows.map(s => { const c = courseOf(S, s); const pg = S.ix.prog.get(c.programme_id); const yours = myProgIds.includes(c.programme_id);
        return `<tr class="${yours ? 'row-yours' : ''}"><td><span class="lvl lvl-${c.level}">${c.level}</span></td><td>${esc(pg?.code || '')}${yours ? ' <span class="chip chip-role">Yours</span>' : ''}</td>
          <td><span class="code">${esc(c.code)}</span> ${esc(s.section_no)} <span class="small">${esc(c.title)}</span></td>
          <td>${s.faculty_id ? esc(facName(S, s.faculty_id)) + loadChip(s.faculty_id) : '<span class="unstaffed">Unstaffed</span>'}</td>
          <td>${statusBadge(s.status)}</td><td class="small">${s.day ? `${s.day} ${s.start_time}-${s.end_time}` : 'Not set'}</td></tr>`; }).join('')}</tbody></table></div>${pager(info, 'ap')}` : emptyState('No sections match.')}`;
  on(el, 'click', '[data-at]', (e, b) => { st.allTab = b.dataset.at; App.render(); $(`[data-at="${st.allTab}"]`)?.focus(); });
  $('#ap-lvl', el).onchange = e => { st.lvl = e.target.value; st.page = 1; App.render(); };
  $('#ap-prog', el).onchange = e => { st.prog = e.target.value; st.page = 1; App.render(); };
  const qi = $('#ap-q', el);
  qi.onchange = () => { st.q = qi.value; st.page = 1; App.render(); const n = $('#ap-q'); n?.focus(); };
  on(el, 'click', '[data-page]', (e, b) => { st.page = +b.dataset.page.split(':')[1]; App.render(); });
  on(el, 'click', '[data-ax]', (e, b) => {
    const cols = [{ label: 'Level', get: s => courseOf(S, s).level }, { label: 'Programme', get: s => S.ix.prog.get(courseOf(S, s).programme_id)?.code }, { label: 'Course', get: s => courseOf(S, s).code },
      { label: 'Section', get: s => s.section_no }, { label: 'Title', get: s => courseOf(S, s).title }, { label: 'Lecturer', get: s => s.faculty_id ? facName(S, s.faculty_id) : 'Unstaffed' },
      { label: 'Status', get: s => STATUS[s.status]?.label || s.status }, { label: 'Day', get: s => s.day || '' }, { label: 'Start', get: s => s.start_time || '' }, { label: 'End', get: s => s.end_time || '' }];
    (b.dataset.ax === 'csv' ? exportCSV : exportXLSX)('all-programmes-' + term, cols, rows, 'All programmes');
  });
}

// Effective course limit for any lecturer: from my own lecturers' full load, otherwise the number the
// database gives coordinators (faculty_availability), never the reason for a reduced limit.
function limitOf(S, fid, term) {
  if (S.ix.fac.has(fid)) return loadOf(S, fid, term).limit;
  return S.limits?.[term]?.get(fid) ?? S.settings.course_limit;
}

// Workload of every lecturer in both levels: course counts only (these follow from the shared schedule).
// Duties, supervision and leave detail stay limited to my own lecturers (Lecturer workload tab).
function allCounts(App, el, sub) {
  const S = App.S; const st = App.state.coord; const term = App.term;
  const myProgIds = S.programme_coordinators.filter(p => p.user_id === S.me.id).map(p => p.programme_id);
  const links = S.coordLinks || S.programme_coordinators;
  const secs = S.sections.filter(s => s.term_id === term && s.status !== 'withdrawn' && s.faculty_id);
  const byFac = new Map();
  for (const s of secs) { if (!byFac.has(s.faculty_id)) byFac.set(s.faculty_id, []); byFac.get(s.faculty_id).push(s); }
  const rows = [...byFac.entries()].map(([fid, list]) => {
    const ug = list.filter(s => courseOf(S, s).level === 'UG').length, pg = list.length - ug, lim = limitOf(S, fid, term);
    const progs = [...new Set(list.map(s => courseOf(S, s).programme_id))];
    return { fid, name: facName(S, fid), ug, pg, n: list.length, lim, progs, both: ug && pg, mine: progs.some(p => myProgIds.includes(p)) };
  }).filter(r => (!st.clvl || (st.clvl === 'both' ? r.both : st.clvl === 'UG' ? r.ug : r.pg)) && (!st.q || r.name.toLowerCase().includes(st.q.toLowerCase())))
    .sort((a, b) => (b.n - b.lim) - (a.n - a.lim) || a.name.localeCompare(b.name));
  const unavailable = S.unavailable?.[term] || new Set();
  el.innerHTML = `${sub}<div class="toolbar">${App.termSelect('ac-term')}
      <label class="inline-field"><span>Show</span><select id="ac-lvl">${opt('', 'Everyone teaching', st.clvl)}${opt('both', 'Teaching in both UG and PG', st.clvl)}${opt('UG', 'Teaching UG', st.clvl)}${opt('PG', 'Teaching PG', st.clvl)}</select></label>
      <label class="inline-field"><span>Search</span><input type="search" id="ac-q" value="${esc(st.q)}" placeholder="Lecturer"></label>
      <div class="toolbar-end"><button class="btn" data-acx="csv">CSV</button><button class="btn" data-acx="xlsx">Excel</button></div></div>
    <p class="small muted">Every lecturer with existing assignments in ${esc(termLabel(S, term))}, counted across UG and PG against their course limit (${S.settings.course_limit}, or lower after a partial release). Duties and leave detail show only for lecturers in your programmes, under <b>Lecturer workload</b>.</p>
    <div class="kpis">${kpi('Lecturers teaching', rows.length)}${kpi('In both UG and PG', rows.filter(r => r.both).length, 'blue')}${kpi('At their limit', rows.filter(r => r.n === r.lim).length, 'amber')}${kpi('Over their limit', rows.filter(r => r.n > r.lim).length, rows.some(r => r.n > r.lim) ? 'red' : '')}</div>
    ${rows.length ? `<div class="table-wrap"><table class="data"><thead><tr><th scope="col">Lecturer</th><th scope="col">UG</th><th scope="col">PG</th><th scope="col">Courses / limit</th><th scope="col">Programmes</th><th scope="col">Coordinators to contact</th></tr></thead><tbody>
      ${rows.map(r => `<tr class="${r.mine ? 'row-yours' : ''}"><th scope="row">${esc(r.name)}${unavailable.has(r.fid) ? ' <span class="flag flag-grey"><span class="flag-dot" aria-hidden="true"></span>Unavailable</span>' : ''}</th><td>${r.ug}</td><td>${r.pg}</td>
        <td><span class="flag ${r.n > r.lim ? 'flag-red' : r.n === r.lim ? 'flag-amber' : 'flag-blue'}"><span class="flag-dot" aria-hidden="true"></span>${r.n} / ${r.lim}${r.n > r.lim ? ' · over' : r.n === r.lim ? ' · full' : ''}</span></td>
        <td>${r.progs.map(pid => { const pg = S.ix.prog.get(pid); return `<span class="lvl lvl-${pg.level}">${pg.level}</span> ${esc(pg.code)}${myProgIds.includes(pid) ? ' <span class="chip chip-role">Yours</span>' : ''}`; }).join('<br>')}</td>
        <td class="small">${[...new Set(r.progs.filter(p => !myProgIds.includes(p)).flatMap(p => links.filter(l => l.programme_id === p).map(l => l.user_id)))].filter(u => u !== S.me.id)
          .map(u => `${esc(S.ix.user.get(u)?.full_name || '')} <button class="btn btn-sm btn-ghost" data-dm="${u}" data-dmfac="${r.fid}">Message</button>`).join('<br>') || '<span class="muted">Only your programmes</span>'}</td></tr>`).join('')}
    </tbody></table></div>` : emptyState('No lecturers match.')}`;
  on(el, 'click', '[data-at]', (e, b) => { st.allTab = b.dataset.at; App.render(); $(`[data-at="${st.allTab}"]`)?.focus(); });
  $('#ac-lvl', el).onchange = e => { st.clvl = e.target.value; App.render(); };
  const qi = $('#ac-q', el); qi.onchange = () => { st.q = qi.value; App.render(); $('#ac-q')?.focus(); };
  bindDm(App, el);
  on(el, 'click', '[data-acx]', (e, b) => (b.dataset.acx === 'csv' ? exportCSV : exportXLSX)('lecturer-course-counts-' + term, [
    { label: 'Lecturer', get: r => r.name }, { label: 'UG courses', get: r => r.ug }, { label: 'PG courses', get: r => r.pg }, { label: 'Total', get: r => r.n }, { label: 'Limit', get: r => r.lim },
    { label: 'Programmes', get: r => r.progs.map(p => S.ix.prog.get(p)?.code).join('; ') }], rows, 'Course counts'));
}
