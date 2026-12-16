// Faculty Load Panel: every lecturer, courses vs limit (UG + PG), duties, total workload vs threshold, leave.
import { esc, $, on, modal, opt, kpi, emptyState, paged, pager } from '../ui.js';
import { loadOf, FTYPE, MODE, courseOf, termLabel, fmtDate, STATUS, LEAVE_TYPE, today } from '../rules.js';
import { exportCSV, exportXLSX } from '../export.js';

export function loadRows(S, term) {
  return S.faculty.filter(f => f.active).map(f => ({ f, L: loadOf(S, f.id, term) }))
    .sort((a, b) => (b.L.over - a.L.over) || (b.L.high - a.L.high) || (b.L.total - a.L.total) || a.f.full_name.localeCompare(b.f.full_name));
}

export function bar(L, scaleMax) {
  const thr = L.threshold != null && L.threshold !== '' ? +L.threshold : null;
  const max = Math.max(scaleMax, L.total, thr || 0, L.limit, 1);
  const cw = L.count / max * 100, dw = L.duty.credit / max * 100;
  return `<div class="wbar" role="img" aria-label="${L.count} courses plus ${L.duty.credit} duty course-equivalents = ${L.total}${thr != null ? `; threshold ${thr}` : ''}">
    <span class="wbar-c ${L.over ? 'is-red' : ''}" style="width:${cw}%"></span><span class="wbar-d ${L.high ? 'is-amber' : ''}" style="width:${dw}%"></span>
    <span class="wbar-lim" style="left:${L.limit / max * 100}%" title="Course limit ${L.limit}"></span>
    ${thr != null ? `<span class="wbar-thr" style="left:${thr / max * 100}%" title="Workload threshold ${thr}"></span>` : ''}</div>`;
}

export function render(App, el) {
  const S = App.S; const st = App.state.load || (App.state.load = { q: '', type: '', dept: '' });
  let rows = loadRows(S, App.term);
  const depts = [...new Set(S.faculty.map(f => f.department))].sort();
  const view = rows.filter(r => (!st.type || r.f.type === st.type) && (!st.dept || r.f.department === st.dept) && (!st.q || r.f.full_name.toLowerCase().includes(st.q.toLowerCase())));
  const scaleMax = Math.max(4, ...rows.map(r => r.L.total));
  const thr = S.settings.workload_threshold;
  const unset = S.duty_weightings.every(w => w.value == null);
  const info = paged(view, App.state.page?.load || 1, 40);
  el.innerHTML = `
  <div class="toolbar">${App.termSelect()}
    <label class="inline-field"><span>Search</span><input type="search" id="lq" value="${esc(st.q)}" placeholder="Lecturer name"></label>
    <label class="inline-field"><span>Type</span><select id="lt"><option value="">All</option>${Object.entries(FTYPE).map(([k, v]) => opt(k, v, st.type)).join('')}</select></label>
    <label class="inline-field"><span>Department</span><select id="ld"><option value="">All</option>${depts.map(d => opt(d, d, st.dept)).join('')}</select></label>
    <div class="toolbar-end"><button class="btn" data-x="csv">CSV</button><button class="btn" data-x="xlsx">Excel workload report</button></div>
  </div>
  ${unset || thr == null || thr === '' ? `<div class="notice" role="note"><b>Duty credit is not counted yet.</b> ${unset ? 'The Director has not set course-equivalent weightings for supervision and duties. ' : ''}${thr == null || thr === '' ? 'No total-workload threshold is set, so the amber "High total workload" warning is off.' : ''}</div>` : ''}
  <div class="kpis">
    ${kpi('Lecturers', rows.length)}
    ${kpi('Over course limit', rows.filter(r => r.L.over).length, 'red', `Limit ${S.settings.course_limit}, UG + PG`)}
    ${kpi('High total workload', rows.filter(r => r.L.high).length, 'amber', thr != null && thr !== '' ? `Threshold ${thr}` : 'Threshold not set')}
    ${kpi('On leave this term', rows.filter(r => r.L.onLeave).length, 'grey')}
    ${kpi('Partial release', rows.filter(r => r.L.released).length, 'blue')}
  </div>
  <section class="panel"><h2 class="sr-only">Lecturers</h2>
  ${view.length ? `<div class="table-wrap"><table class="data load-table"><caption class="sr-only">Faculty load for ${esc(termLabel(S, App.term))}. Over-limit and high-workload lecturers are listed first.</caption>
    <thead><tr><th scope="col">Lecturer</th><th scope="col">Courses vs limit</th><th scope="col">Supervision</th><th scope="col">Admin duties</th><th scope="col">Total workload <span class="small">(courses + duties)</span></th><th scope="col">Leave / release</th><th scope="col"><span class="sr-only">Details</span></th></tr></thead>
    <tbody>${info.rows.map(({ f, L }) => `<tr class="${L.over ? 'row-red' : L.high ? 'row-amber' : L.onLeave ? 'row-grey' : ''}">
      <th scope="row"><span class="fac-name">${esc(f.full_name)}</span><br><span class="small muted">${FTYPE[f.type]} · ${esc(f.department)}</span></th>
      <td><b class="${L.over ? 'txt-red' : ''}">${L.count} / ${L.limit}</b>${L.over ? ' <span class="flag flag-red"><span class="flag-dot" aria-hidden="true"></span>Over limit</span>' : ''}<br><span class="small muted">UG ${L.ug} · PG ${L.pg} · ${L.credits} credits${L.overCredits ? ` <span class="txt-red">(max ${L.maxCredits})</span>` : ''}</span></td>
      <td>${L.duty.sup.length}${L.duty.sup.length ? `<br><span class="small muted">${summarizeSup(L.duty.sup)}</span>` : ''}</td>
      <td>${L.duty.duties.length ? L.duty.duties.map(d => `<span class="small">${esc(d.title)}</span>`).join('<br>') : '<span class="muted">None</span>'}</td>
      <td class="wcell">${bar(L, scaleMax)}<span class="small"><b>${L.total}</b> = ${L.count} + ${L.duty.unset && !L.duty.credit ? '<span class="muted">duties not weighted</span>' : L.duty.credit}${L.high ? ' <span class="flag flag-amber"><span class="flag-dot" aria-hidden="true"></span>High total workload</span>' : ''}</span></td>
      <td>${L.onLeave ? `<span class="flag flag-grey"><span class="flag-dot" aria-hidden="true"></span>On leave</span><br><span class="small">${fmtDate(L.leave.start_date)} to ${fmtDate(L.leave.end_date)}</span>` : L.released ? `<span class="flag flag-blue"><span class="flag-dot" aria-hidden="true"></span>Partial release: ${L.released}</span>` : '<span class="muted">Available</span>'}</td>
      <td><button class="btn btn-sm" data-fac="${f.id}" aria-label="Details for ${esc(f.full_name)}">Details</button></td>
    </tr>`).join('')}</tbody></table></div>${pager(info, 'load')}` : emptyState('No lecturers match.')}
  <p class="small muted legend-line"><span class="lg-c"></span> Courses <span class="lg-d"></span> Duty course-equivalents <span class="lg-lim"></span> Course limit <span class="lg-thr"></span> Workload threshold</p>
  </section>`;
  const set = () => { st.q = $('#lq', el).value; st.type = $('#lt', el).value; st.dept = $('#ld', el).value; App.state.page = {}; render(App, el); const q = $('#lq', el); q.focus(); q.setSelectionRange(q.value.length, q.value.length); };
  $('#lq', el).addEventListener('input', set); $('#lt', el).onchange = set; $('#ld', el).onchange = set;
  on(el, 'click', '[data-page]', (e, b) => { const [id, p] = b.dataset.page.split(':'); (App.state.page ||= {})[id] = +p; render(App, el); });
  on(el, 'click', '[data-fac]', (e, b) => facultyDrill(App, b.dataset.fac, App.term));
  on(el, 'click', '[data-x]', (e, b) => {
    const cols = workloadCols(S);
    const name = `workload-${App.term}`;
    (b.dataset.x === 'csv' ? exportCSV : exportXLSX)(name, cols, view, 'Workload');
  });
}

export function workloadCols(S) {
  return [
    { label: 'Lecturer', get: r => r.f.full_name }, { label: 'Staff ID', get: r => r.f.staff_id }, { label: 'Type', get: r => FTYPE[r.f.type] },
    { label: 'Department', get: r => r.f.department }, { label: 'UG courses', get: r => r.L.ug }, { label: 'PG courses', get: r => r.L.pg },
    { label: 'Courses taught', get: r => r.L.count }, { label: 'Course limit', get: r => r.L.limit }, { label: 'Over limit', get: r => r.L.over ? 'YES' : '' },
    { label: 'Supervisees', get: r => r.L.duty.sup.length }, { label: 'Admin duties', get: r => r.L.duty.duties.map(d => d.title).join('; ') },
    { label: 'Duty course-equivalents', get: r => r.L.duty.credit }, { label: 'Total workload', get: r => r.L.total },
    { label: 'Threshold', get: r => r.L.threshold ?? '' }, { label: 'High workload', get: r => r.L.high ? 'YES' : '' },
    { label: 'On leave', get: r => r.L.onLeave ? 'On leave' : '' }, { label: 'Courses released', get: r => r.L.released || '' },
  ];
}

function summarizeSup(sup) {
  const m = {}; for (const s of sup) { const k = `${s.level} ${s.role}`; m[k] = (m[k] || 0) + 1; }
  return Object.entries(m).map(([k, v]) => `${v} ${k}`).join(', ');
}

// Drill-down: courses, duties, supervision and leave dates for one lecturer.
export async function facultyDrill(App, fid, term) {
  const S = App.S; const f = S.ix.fac.get(fid); const L = loadOf(S, fid, term);
  const canSeeReason = App.role === 'director' || App.role === 'contracts_officer';
  const leave = S.leave.filter(l => l.faculty_id === fid && l.status === 'approved' && l.end_date >= today()).sort((a, b) => a.start_date.localeCompare(b.start_date));
  const body = `<p>${FTYPE[f.type]} · ${esc(f.department)} · Staff ID ${esc(f.staff_id)} · Expertise: ${esc(f.expertise.join(', '))}</p>
    <div class="load-mini ${L.over ? 'is-red' : L.high ? 'is-amber' : ''}">${esc(termLabel(S, term))}: <b>${L.count}/${L.limit}</b> courses · duty credit ${L.duty.unset ? '(some weightings not set) ' : ''}${L.duty.credit} · total <b>${L.total}</b></div>
    <h3 class="h3">Courses</h3>${L.secs.length ? `<ul class="stack">${L.secs.map(s => { const c = courseOf(S, s); return `<li><b>${esc(c.code)} ${esc(s.section_no)}</b> ${esc(c.title)} · ${c.level} · ${MODE[c.delivery_mode]} · ${s.day || ''} ${s.start_time || ''} · ${esc(STATUS[s.status].label)}</li>`; }).join('')}</ul>` : '<p class="muted">No courses this term.</p>'}
    <h3 class="h3">Supervision and duties</h3>${L.duty.items.length ? `<ul class="stack">${L.duty.items.map(i => `<li>${esc(i.label)} · <span class="small">${i.w == null ? 'weighting not set' : i.w + ' course-equivalent'}</span></li>`).join('')}</ul>` : '<p class="muted">None recorded.</p>'}
    <h3 class="h3">Leave and release</h3>${leave.length ? `<ul class="stack">${leave.map(l => `<li>${l.is_full ? 'On leave' : `Partial release (${l.courses_released} course${l.courses_released === 1 ? '' : 's'})`}: ${fmtDate(l.start_date)} to ${fmtDate(l.end_date)}${canSeeReason && S.ix.leavePriv.get(l.id) ? ` · ${esc(LEAVE_TYPE[S.ix.leavePriv.get(l.id).leave_type])}` : ''}</li>`).join('')}</ul>${canSeeReason ? '' : '<p class="small muted">Leave type and reasons are visible only to the lecturer, the Director and the Contracts/Admin officer.</p>'}` : '<p class="muted">No leave recorded.</p>'}`;
  await modal({ title: f.full_name, body, wide: true });
}
