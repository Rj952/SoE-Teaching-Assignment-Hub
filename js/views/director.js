// Director Overview: override approval queue, Overrides Register, workload overview, leave calendar, totals, settings.
import { esc, $, $$, on, toast, modal, opt, field, kpi, emptyState, statusBadge } from '../ui.js';
import {
  loadOf, facName, courseOf, termLabel, fmtDate, fmtDateTime, ROLE_TYPE, LEAVE_TYPE, MODE, STATUS, today, overlaps,
  workingDaysSince, daysBetween, currentAY,
} from '../rules.js';
import { loadRows, bar, facultyDrill, workloadCols } from './load.js';
import { exportCSV, exportXLSX } from '../export.js';

const TABS = [['queue', 'Override queue'], ['register', 'Overrides Register'], ['workload', 'Workload'], ['leave', 'Leave calendar'], ['totals', 'Totals'], ['settings', 'Settings']];

export function render(App, el) {
  const st = App.state.dir || (App.state.dir = { tab: 'queue', reg: {} });
  const S = App.S;
  const pending = S.overrides.filter(o => ['pending', 'more_info'].includes(o.status));
  el.innerHTML = `<div class="toolbar">${App.termSelect()}</div>
    <div class="tabs big" role="tablist" aria-label="Director sections">${TABS.map(([k, l]) => `<button role="tab" class="tab" data-dtab="${k}" aria-selected="${st.tab === k}">${l}${k === 'queue' && pending.length ? ` <span class="count">${pending.length}</span>` : ''}</button>`).join('')}</div>
    <div id="dir-body" role="tabpanel"></div>`;
  on(el, 'click', '[data-dtab]', (e, b) => { st.tab = b.dataset.dtab; render(App, el); });
  const body = $('#dir-body', el);
  ({ queue, register, workload, leave: leaveCal, totals, settings })[st.tab](App, body);
}

// ---------------------------------------------------------------- queue
function queue(App, el) {
  const S = App.S;
  const list = S.overrides.filter(o => ['pending', 'more_info'].includes(o.status)).sort((a, b) => a.requested_at.localeCompare(b.requested_at));
  const remind = S.settings.override_reminder_working_days;
  el.innerHTML = list.length ? list.map(o => {
    const s = S.ix.sec.get(o.section_ids[0]); const c = courseOf(S, s); const L = loadOf(S, o.faculty_id, o.term_id);
    const wd = workingDaysSince(o.requested_at);
    const leave = S.leave.filter(l => l.faculty_id === o.faculty_id && l.status === 'approved' && l.end_date >= today());
    return `<article class="panel ovr-card ${o.status === 'more_info' ? 'is-info' : ''}" aria-labelledby="o-${o.id}">
      <header class="ovr-head"><h2 id="o-${o.id}">${esc(facName(S, o.faculty_id))} <span class="muted">·</span> ${esc(c.code)} ${esc(s.section_no)} <span class="lvl lvl-${c.level}">${c.level}</span></h2>
        <span class="small">${esc(termLabel(S, o.term_id))} · requested by ${esc(S.ix.user.get(o.requested_by)?.full_name)} ${fmtDateTime(o.requested_at)}
        ${o.status === 'pending' && wd > remind ? `<span class="flag flag-red"><span class="flag-dot" aria-hidden="true"></span>Waiting ${wd} working days</span>` : ''}
        ${o.status === 'more_info' ? '<span class="flag flag-amber"><span class="flag-dot" aria-hidden="true"></span>Waiting on scheduler for more info</span>' : ''}</span></header>
      <div class="ovr-grid">
        <div><h3 class="h3">Request</h3><p><b>${esc(ROLE_TYPE[o.role_type])}</b></p><p class="quote">“${esc(o.reason)}”</p>${o.director_comment ? `<p class="small">Your last comment: “${esc(o.director_comment)}”</p>` : ''}</div>
        <div><h3 class="h3">Full semester load</h3>
          <p><b class="txt-red">${L.count} courses</b> against a limit of ${L.limit}${L.released ? ` (reduced from ${S.settings.course_limit} by partial release)` : ''} · UG ${L.ug}, PG ${L.pg}</p>
          ${bar(L, Math.max(5, L.total))}
          <ul class="small stack-tight">${L.secs.map(x => `<li>${esc(courseOf(S, x).code)} ${esc(x.section_no)} · ${esc(courseOf(S, x).title)} · ${STATUS[x.status].label}</li>`).join('')}</ul></div>
        <div><h3 class="h3">Supervision and duties</h3>
          ${L.duty.items.length ? `<ul class="small stack-tight">${L.duty.items.map(i => `<li>${esc(i.label)}${i.w != null ? ` · ${i.w}` : ''}</li>`).join('')}</ul>` : '<p class="muted small">None recorded.</p>'}
          <p class="small">Duty credit: <b>${L.duty.credit}</b>${L.duty.unset ? ' (some weightings not set)' : ''} · Total workload <b>${L.total}</b>${L.threshold != null && L.threshold !== '' ? ` vs threshold ${L.threshold}` : ''}</p>
          <h3 class="h3">Leave status</h3>${leave.length ? leave.map(l => `<p class="small">${l.is_full ? 'On leave' : `Partial release (${l.courses_released})`} ${fmtDate(l.start_date)} to ${fmtDate(l.end_date)}${S.ix.leavePriv.get(l.id) ? ` · ${esc(LEAVE_TYPE[S.ix.leavePriv.get(l.id).leave_type])}` : ''}</p>`).join('') : '<p class="small muted">No current leave.</p>'}</div>
      </div>
      <form class="decide" data-oid="${o.id}">
        <label class="field"><span class="field-label">Comment to the scheduler</span><textarea name="comment" rows="2"></textarea></label>
        <div class="decide-btns">
          <button class="btn btn-primary" value="approved">Approve</button>
          <button class="btn btn-danger" value="declined">Decline</button>
          <button class="btn" value="more_info">Ask for more info</button>
          <button type="button" class="btn btn-ghost" data-fac="${o.faculty_id}">Open lecturer details</button>
          ${S.programme_coordinators.filter(p => p.programme_id === c.programme_id).map(p => `<button type="button" class="btn btn-ghost" data-dm="${p.user_id}" data-dmfac="${o.faculty_id}">Message ${esc(S.ix.user.get(p.user_id)?.full_name || 'coordinator')} (${esc(S.ix.prog.get(c.programme_id)?.code || '')})</button>`).join('')}
        </div></form>
    </article>`;
  }).join('') : emptyState('No override requests are waiting for you.');
  on(el, 'click', '[data-fac]', (e, b) => facultyDrill(App, b.dataset.fac, App.term));
  on(el, 'click', '[data-dm]', (e, b) => { App.state.msg = { with: b.dataset.dm, about: b.dataset.dmfac || '' }; App.go('messages'); });
  $$('form.decide', el).forEach(f => f.addEventListener('submit', async e => {
    e.preventDefault();
    const decision = e.submitter.value; const comment = f.comment.value.trim();
    if ((decision === 'more_info' || decision === 'declined') && !comment) { toast('Add a comment so the scheduler knows what to do next.', 'error'); f.comment.focus(); return; }
    await App.be.decideOverride(f.dataset.oid, decision, comment);
    toast({ approved: 'Override approved.', declined: 'Override declined: the section returns to the scheduler as unstaffed.', more_info: 'Sent back for more information.' }[decision]);
    App.refresh();
  }));
}

// ---------------------------------------------------------------- register
export function registerRows(App) {
  const S = App.S; const f = App.state.dir?.reg || {};
  return S.overrides.filter(o => {
    const t = S.ix.term.get(o.term_id);
    return (!f.year || t.academic_year_id === f.year) && (!f.sem || t.name === f.sem) && (!f.fac || o.faculty_id === f.fac) && (!f.reason || o.role_type === f.reason) && (!f.status || o.status === f.status);
  }).sort((a, b) => b.requested_at.localeCompare(a.requested_at));
}
export function registerCols(S) {
  return [
    { label: 'Faculty', get: o => facName(S, o.faculty_id) },
    { label: 'Course(s)', get: o => o.section_ids.map(id => { const s = S.ix.sec.get(id); return s ? courseOf(S, s).code + ' ' + s.section_no : ''; }).join(', ') },
    { label: 'Semester', get: o => termLabel(S, o.term_id) },
    { label: 'Course count', get: o => o.course_count }, { label: 'Limit', get: o => o.course_limit },
    { label: 'Additional role', get: o => ROLE_TYPE[o.role_type] }, { label: 'Reason', get: o => o.reason },
    { label: 'Decision', get: o => ({ pending: 'Pending', approved: 'Approved', declined: 'Declined', more_info: 'More info needed' }[o.status]) },
    { label: 'Director comment', get: o => o.director_comment || '' },
    { label: 'Requested', get: o => fmtDate(o.requested_at) }, { label: 'Decided', get: o => o.decided_at ? fmtDate(o.decided_at) : '' },
    { label: 'Decided by', get: o => o.decided_by ? (S.ix.user.get(o.decided_by)?.full_name || '') : '' },
  ];
}
function register(App, el) {
  const S = App.S; const f = App.state.dir.reg;
  const rows = registerRows(App); const cols = registerCols(S);
  const facs = [...new Set(S.overrides.map(o => o.faculty_id))].map(id => S.ix.fac.get(id)).filter(Boolean);
  el.innerHTML = `<form class="filters" id="reg-f">
      <label class="inline-field"><span>Year</span><select name="year"><option value="">All</option>${S.academic_years.map(y => opt(y.id, y.label, f.year)).join('')}</select></label>
      <label class="inline-field"><span>Semester</span><select name="sem"><option value="">All</option>${['Semester 1', 'Semester 2', 'Summer'].map(x => opt(x, x, f.sem)).join('')}</select></label>
      <label class="inline-field"><span>Faculty</span><select name="fac"><option value="">All</option>${facs.map(x => opt(x.id, x.full_name, f.fac)).join('')}</select></label>
      <label class="inline-field"><span>Reason</span><select name="reason"><option value="">All</option>${Object.entries(ROLE_TYPE).map(([k, v]) => opt(k, v, f.reason)).join('')}</select></label>
      <label class="inline-field"><span>Decision</span><select name="status"><option value="">All</option>${[['pending', 'Pending'], ['approved', 'Approved'], ['declined', 'Declined'], ['more_info', 'More info']].map(([k, v]) => opt(k, v, f.status)).join('')}</select></label>
      <div class="toolbar-end"><button type="button" class="btn" data-x="csv">CSV</button><button type="button" class="btn" data-x="xlsx">Excel</button></div></form>
    ${rows.length ? `<div class="table-wrap"><table class="data"><caption class="sr-only">Overrides Register</caption><thead><tr>${cols.map(c => `<th scope="col">${esc(c.label)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(o => `<tr>${cols.map(c => `<td>${esc(c.get(o))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : emptyState('No overrides match.')}`;
  const fm = $('#reg-f', el);
  fm.addEventListener('change', () => { App.state.dir.reg = Object.fromEntries(new FormData(fm)); register(App, el); });
  on(el, 'click', '[data-x]', (e, b) => (b.dataset.x === 'csv' ? exportCSV : exportXLSX)('overrides-register', cols, registerRows(App), 'Overrides'));
}

// ---------------------------------------------------------------- workload
function workload(App, el) {
  const S = App.S; const rows = loadRows(S, App.term);
  const totals = rows.map(r => r.L.total);
  const max = Math.max(4, ...totals);
  const bins = []; const step = 0.5;
  for (let v = 0; v <= Math.ceil(max / step) * step; v += step) bins.push({ from: v, n: 0 });
  for (const t of totals) bins[Math.min(bins.length - 1, Math.floor(t / step))].n++;
  const top = Math.max(1, ...bins.map(b => b.n));
  const thr = S.settings.workload_threshold;
  el.innerHTML = `<div class="kpis">
      ${kpi('Over course limit', rows.filter(r => r.L.over).length, 'red', `limit ${S.settings.course_limit}`)}
      ${kpi('Over workload threshold', rows.filter(r => r.L.high || (thr != null && thr !== '' && r.L.total > +thr)).length, 'amber', thr != null && thr !== '' ? `threshold ${thr}` : 'threshold not set')}
      ${kpi('Average total workload', (totals.reduce((a, b) => a + b, 0) / (totals.length || 1)).toFixed(2))}
      ${kpi('Lecturers with no courses', rows.filter(r => !r.L.count && !r.L.onLeave).length, 'blue')}</div>
    <section class="panel"><h2>Distribution of total workload (courses + duty course-equivalents)</h2>
      <div class="histo" role="img" aria-label="Histogram of total workload across ${rows.length} lecturers">${bins.map(b => `<div class="histo-col"><span class="histo-n">${b.n || ''}</span><span class="histo-bar ${thr != null && thr !== '' && b.from >= +thr ? 'is-amber' : ''}" style="height:${b.n / top * 140}px"></span><span class="histo-l">${b.from}</span></div>`).join('')}</div>
      <table class="sr-only"><caption>Workload distribution</caption><tr><th>From</th><th>Lecturers</th></tr>${bins.map(b => `<tr><td>${b.from}</td><td>${b.n}</td></tr>`).join('')}</table>
    </section>
    <section class="panel"><h2>Highest workloads</h2><ul class="stack">${rows.slice(0, 10).map(r => `<li class="load-li"><button class="link" data-fac="${r.f.id}">${esc(r.f.full_name)}</button> ${bar(r.L, max)} <span class="small">${r.L.count} courses + ${r.L.duty.credit} = <b>${r.L.total}</b></span></li>`).join('')}</ul>
    <p><button class="btn" data-x="xlsx">Download workload report (Excel)</button></p></section>`;
  on(el, 'click', '[data-fac]', (e, b) => facultyDrill(App, b.dataset.fac, App.term));
  on(el, 'click', '[data-x]', () => exportXLSX(`workload-${App.term}`, workloadCols(S), rows, 'Workload'));
}

// ---------------------------------------------------------------- leave calendar
function leaveCal(App, el) {
  const S = App.S; const td = today();
  const ay = currentAY(S);
  const from = td > ay.start_date ? td.slice(0, 8) + '01' : ay.start_date;
  const end = new Date(from); end.setMonth(end.getMonth() + 9); const to = end.toISOString().slice(0, 10);
  const span = daysBetween(from, to);
  const list = S.leave.filter(l => l.end_date >= td && l.start_date <= to).sort((a, b) => a.start_date.localeCompare(b.start_date));
  const months = []; const m = new Date(from); while (m.toISOString().slice(0, 10) < to) { months.push(new Date(m)); m.setMonth(m.getMonth() + 1); }
  const reassign = S.sections.filter(s => s.needs_reassignment && s.status !== 'withdrawn' && S.ix.term.get(s.term_id).end_date >= td);
  const cols = [
    { label: 'Faculty', get: l => facName(S, l.faculty_id) }, { label: 'Type', get: l => LEAVE_TYPE[S.ix.leavePriv.get(l.id)?.leave_type] || '' },
    { label: 'Full / partial', get: l => l.is_full ? 'Full' : `Partial (${l.courses_released} released)` }, { label: 'Start', get: l => l.start_date }, { label: 'End', get: l => l.end_date },
    { label: 'Status', get: l => l.status }, { label: 'Approved', get: l => l.approval_date || '' },
  ];
  el.innerHTML = `<section class="panel"><div class="panel-head"><h2>Who is away when</h2><div><button class="btn" data-x="csv">CSV</button> <button class="btn" data-x="xlsx">Excel</button></div></div>
    <div class="gantt" role="img" aria-label="Leave calendar from ${fmtDate(from)} to ${fmtDate(to)}">
      <div class="gantt-head">${months.map(mm => `<span style="width:${100 / months.length}%">${mm.toLocaleDateString('en-GB', { month: 'short', year: '2-digit' })}</span>`).join('')}</div>
      ${list.map(l => { const a = Math.max(0, daysBetween(from, l.start_date)), b = Math.min(span, daysBetween(from, l.end_date)); return `<div class="leave-row"><span class="leave-name">${esc(facName(S, l.faculty_id))}</span><div class="leave-track"><div class="leave-block ${l.is_full ? '' : 'leave-partial'} ${l.status !== 'approved' ? 'leave-pending' : ''}" style="left:${a / span * 100}%;width:${Math.max(1.5, (b - a) / span * 100)}%">${esc(LEAVE_TYPE[S.ix.leavePriv.get(l.id)?.leave_type] || 'Leave')}${l.status !== 'approved' ? ' (awaiting approval)' : ''}</div></div></div>`; }).join('') || '<p class="muted">No current or upcoming leave.</p>'}
    </div>
    <table class="sr-only"><caption>Leave list</caption>${list.map(l => `<tr><td>${esc(facName(S, l.faculty_id))}</td><td>${l.start_date} to ${l.end_date}</td></tr>`).join('')}</table></section>
    <section class="panel"><h2>Sections needing reassignment</h2>${reassign.length ? `<ul class="stack">${reassign.map(s => `<li><b>${esc(courseOf(S, s).code)} ${esc(s.section_no)}</b> · ${esc(termLabel(S, s.term_id))} · was ${esc(facName(S, s.faculty_id))}</li>`).join('')}</ul>` : '<p class="muted">None.</p>'}</section>`;
  on(el, 'click', '[data-x]', (e, b) => (b.dataset.x === 'csv' ? exportCSV : exportXLSX)('leave-calendar', cols, list, 'Leave'));
}

// ---------------------------------------------------------------- totals
function totals(App, el) {
  const S = App.S; const secs = S.sections.filter(s => s.term_id === App.term && s.status !== 'withdrawn');
  const byProg = S.programmes.map(p => {
    const ss = secs.filter(s => courseOf(S, s).programme_id === p.id);
    const cap = ss.reduce((a, s) => a + (s.cap || 0), 0), en = ss.reduce((a, s) => a + (s.actual_enrolment ?? s.expected_enrolment ?? 0), 0);
    return { p, n: ss.length, unstaffed: ss.filter(s => !s.faculty_id).length, published: ss.filter(s => s.status === 'published').length, cap, en };
  });
  const spend = S.contracts.filter(c => c.term_id === App.term).reduce((a, c) => a + (c.rate || 0) * (c.hours || 0), 0);
  const lv = l => byProg.filter(x => x.p.level === l).reduce((a, x) => a + x.n, 0);
  el.innerHTML = `<div class="kpis">${kpi('UG sections', lv('UG'), 'blue')}${kpi('PG sections', lv('PG'), 'blue')}
      ${kpi('Unstaffed', secs.filter(s => !s.faculty_id).length, 'red')}${kpi('Adjunct spend', 'JMD ' + spend.toLocaleString('en-GB'), '', 'rate × hours, this term')}</div>
    <section class="panel"><h2>By programme · ${esc(termLabel(S, App.term))}</h2><div class="table-wrap"><table class="data"><thead><tr><th scope="col">Programme</th><th scope="col">Level</th><th scope="col">Sections</th><th scope="col">Unstaffed</th><th scope="col">Published</th><th scope="col">Enrolment vs caps</th></tr></thead>
    <tbody>${byProg.map(x => `<tr><th scope="row">${esc(x.p.name)}</th><td>${x.p.level}</td><td>${x.n}</td><td class="${x.unstaffed ? 'txt-red' : ''}">${x.unstaffed}</td><td>${x.published}</td>
      <td><div class="meter" role="img" aria-label="${x.en} of ${x.cap}"><span style="width:${Math.min(100, x.cap ? x.en / x.cap * 100 : 0)}%" class="${x.en > x.cap ? 'is-red' : ''}"></span></div><span class="small">${x.en} / ${x.cap}</span></td></tr>`).join('')}</tbody></table></div></section>`;
}

// ---------------------------------------------------------------- settings
function settings(App, el) {
  const S = App.S; const ay = currentAY(S).id;
  const w = dt => S.duty_weightings.find(x => x.duty_type === dt && x.effective_academic_year === ay);
  const groups = { supervision: 'Research supervision (per student)', coordination: 'Programme coordination (per role)', committee: 'Committee and administrative roles (per role)', other: 'Other approved roles (per role)' };
  el.innerHTML = `<form class="panel settings-form" id="set-f"><h2>Teaching load rules</h2>
      <div class="grid3">
        ${field('Course limit per semester (UG + PG combined)', `<input type="number" name="course_limit" min="1" max="12" required value="${S.settings.course_limit}">`, 'The norm is 3.')}
        ${field('Total-workload threshold (course-equivalents)', `<input type="number" step="0.25" min="0" name="workload_threshold" value="${S.settings.workload_threshold ?? ''}" placeholder="Not set">`, 'Courses + duty credit above this shows an amber warning.')}
        ${field('Remind me about pending overrides after (working days)', `<input type="number" name="override_reminder_working_days" min="1" max="20" value="${S.settings.override_reminder_working_days}">`)}
        ${field('Warn about unstaffed sections this many days before term', `<input type="number" name="unstaffed_warning_days" min="1" max="120" value="${S.settings.unstaffed_warning_days}">`)}
      </div><button class="btn btn-primary">Save rules</button></form>
    <form class="panel settings-form" id="w-f"><h2>Duty weightings · effective ${esc(S.ix.year.get(ay).label)}</h2>
      <p class="small">Enter how many <b>course-equivalents</b> each unit is worth. Example: if 4 PhD supervisees equal 1 course, enter 0.25 per student. Leave blank until the School agrees a value; blank counts as 0.</p>
      ${Object.entries(groups).map(([g, gl]) => `<fieldset><legend>${gl}</legend><div class="wgrid">${S.duty_types.filter(d => d.category === g).map(d => `<label class="field"><span class="field-label">${esc(d.label)}</span><input type="number" step="0.05" min="0" name="${d.code}" value="${w(d.code)?.value ?? ''}" placeholder="Blank"></label>`).join('')}</div></fieldset>`).join('')}
      <button class="btn btn-primary">Save weightings</button>
      ${App.be.mode === 'demo' ? '<button type="button" class="btn btn-ghost" id="demo-w">Try example values (demo only, not School norms)</button>' : ''}
    </form>`;
  $('#set-f', el).addEventListener('submit', async e => {
    e.preventDefault(); const d = Object.fromEntries(new FormData(e.target));
    await App.be.saveSettings({ course_limit: +d.course_limit, workload_threshold: d.workload_threshold === '' ? null : +d.workload_threshold, override_reminder_working_days: +d.override_reminder_working_days, unstaffed_warning_days: +d.unstaffed_warning_days });
    toast('Rules saved. Flags update everywhere.'); App.refresh();
  });
  $('#w-f', el).addEventListener('submit', async e => {
    e.preventDefault(); const d = Object.fromEntries(new FormData(e.target));
    for (const t of S.duty_types) { const cur = w(t.code)?.value ?? ''; if (String(cur) !== String(d[t.code])) await App.be.saveWeighting(t.code, d[t.code], ay); }
    toast('Weightings saved.'); App.refresh();
  });
  const demo = $('#demo-w', el);
  if (demo) demo.onclick = () => {
    const ex = { sup_phd_main: 0.25, sup_phd_co: 0.1, sup_edd_main: 0.25, sup_edd_co: 0.1, sup_mphil_main: 0.2, sup_mphil_co: 0.1, sup_ma_main: 0.1, sup_ma_co: 0.05, sup_ug_main: 0.05, sup_ug_co: 0.025, programme_coordination: 1, committee_examinations: 0.25, committee_quality: 0.5, committee_prof_dev: 0.25, committee_grad_studies: 0.5, committee_other: 0.25, research_centre_lead: 1, special_project: 0.5, other_approved: 0.25 };
    for (const [k, v] of Object.entries(ex)) { const i = $(`[name="${k}"]`, el); if (i) i.value = v; }
    const t = $('#set-f [name="workload_threshold"]', el); if (!t.value) t.value = 4;
    toast('Example values filled in. Press both Save buttons to apply. Replace them with the School\'s own norms.', 'warn');
  };
}
