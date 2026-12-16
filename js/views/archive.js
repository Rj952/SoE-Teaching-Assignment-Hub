// Archive: closed terms, ended leave and decided overrides from past terms. Read-only.
import { esc, $, on, opt, emptyState, statusBadge } from '../ui.js';
import { courseOf, facName, termLabel, fmtDate, today, isActiveTerm, LEAVE_TYPE } from '../rules.js';
import { sectionCols } from './board.js';
import { exportCSV, exportXLSX } from '../export.js';

export function render(App, el) {
  const S = App.S; const td = today();
  const past = S.terms.filter(t => !isActiveTerm(S, t.id)).sort((a, b) => b.start_date.localeCompare(a.start_date));
  const st = App.state.arch || (App.state.arch = { term: past[0]?.id });
  const coordinator = App.role === 'coordinator';
  const myProgs = new Set(S.programme_coordinators.filter(p => p.user_id === S.me.id).map(p => p.programme_id));
  const secs = S.sections.filter(s => s.term_id === st.term && s.status !== 'withdrawn' && (!coordinator || myProgs.has(courseOf(S, s).programme_id)))
    .sort((a, b) => courseOf(S, a).code.localeCompare(courseOf(S, b).code));
  const oldLeave = S.leave.filter(l => l.end_date < td);
  el.innerHTML = `<p class="muted small">Closed terms and ended records move here automatically. Everything is read-only.</p>
    <div class="toolbar"><label class="inline-field"><span>Closed term</span><select id="at">${past.map(t => opt(t.id, termLabel(S, t.id), st.term)).join('')}</select></label>
    <div class="toolbar-end"><button class="btn" data-x="csv">CSV</button><button class="btn" data-x="xlsx">Excel</button></div></div>
    <section class="panel"><h2>${esc(termLabel(S, st.term))} · ${secs.length} sections</h2>${secs.length ? `<div class="table-wrap"><table class="data"><thead><tr><th scope="col">Course</th><th scope="col">Lecturer</th><th scope="col">Enrolment / cap</th><th scope="col">Status</th></tr></thead>
      <tbody>${secs.map(s => `<tr><td>${esc(courseOf(S, s).code)} ${esc(s.section_no)} · ${esc(courseOf(S, s).title)}</td><td>${esc(facName(S, s.faculty_id))}</td><td>${s.actual_enrolment ?? '-'} / ${s.cap ?? '-'}</td><td>${statusBadge(s.status)}</td></tr>`).join('')}</tbody></table></div>` : emptyState('No sections.')}</section>
    ${!coordinator && oldLeave.length ? `<section class="panel"><h2>Ended leave</h2><ul class="stack">${oldLeave.map(l => `<li>${esc(facName(S, l.faculty_id))} · ${App.role === 'director' || App.role === 'contracts_officer' ? esc(LEAVE_TYPE[S.ix.leavePriv.get(l.id)?.leave_type] || 'Leave') : 'On leave'} · ${fmtDate(l.start_date)} to ${fmtDate(l.end_date)}</li>`).join('')}</ul></section>` : ''}`;
  $('#at', el).onchange = e => { st.term = e.target.value; render(App, el); };
  on(el, 'click', '[data-x]', (e, b) => (b.dataset.x === 'csv' ? exportCSV : exportXLSX)('archive-' + st.term, sectionCols(S, { coordinator }), secs, 'Archive'));
}
