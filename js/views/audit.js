// Audit log: who changed what, when, with old and new values.
import { esc, $, on, opt, emptyState, paged, pager } from '../ui.js';
import { fmtDateTime } from '../rules.js';
import { exportCSV } from '../export.js';

const FIELDS = ['status', 'faculty_id', 'day', 'start_time', 'end_time', 'room_id', 'cap', 'actual_enrolment', 'needs_reassignment', 'override_approved', 'is_full', 'start_date', 'end_date', 'value', 'course_limit', 'workload_threshold', 'decision', 'warning', 'message', 'reason', 'director_comment', 'full_name', 'email', 'active', 'roles', 'programmes', 'staff_id', 'type', 'department'];

function diff(S, a) {
  const o = a.old_value || {}, n = a.new_value || {};
  const keys = FIELDS.filter(k => k in n || k in o).filter(k => JSON.stringify(o[k]) !== JSON.stringify(n[k]));
  const show = (k, v) => k === 'programmes' ? ((v || []).map(id => S.programmes.find(p => p.id === id)?.code || S.programmes.find(p => p.id === id)?.name || id).join(', ') || 'none') : Array.isArray(v) ? (v.join(', ') || 'none') : k === 'faculty_id' ? (S.ix.fac.get(v)?.full_name || (v ? 'lecturer' : 'none')) : k === 'room_id' ? (S.ix.room.get(v)?.name || (v ? 'room' : 'none')) : v == null ? 'blank' : String(v);
  return keys.map(k => `${k.replace(/_/g, ' ')}: ${a.old_value ? show(k, o[k]) + ' → ' : ''}${show(k, n[k])}`).join('; ');
}
function what(S, a) {
  if (a.table_name === 'sections') { const s = S.ix.sec.get(a.record_id); if (s) { const c = S.ix.course.get(s.course_id); return `${c.code} ${s.section_no}`; } }
  if (a.table_name === 'app_users' || a.table_name === 'user_roles') return 'Person: ' + (S.ix.user.get(a.record_id)?.full_name || 'removed');
  if (a.table_name === 'faculty') return 'Teaching profile: ' + (S.ix.fac.get(a.record_id)?.full_name || '');
  return a.table_name;
}

export function render(App, el) {
  const S = App.S; const st = App.state.audit || (App.state.audit = { table: '', page: 1 });
  const rows = S.audit.filter(a => !st.table || a.table_name === st.table).sort((a, b) => b.at.localeCompare(a.at));
  const info = paged(rows, st.page, 50);
  const tables = [...new Set(S.audit.map(a => a.table_name))].sort();
  el.innerHTML = `<div class="toolbar"><label class="inline-field"><span>Record type</span><select id="au-t"><option value="">All</option>${tables.map(t => opt(t, t, st.table)).join('')}</select></label>
    <div class="toolbar-end"><button class="btn" id="au-x">CSV</button></div></div>
    ${rows.length ? `<div class="table-wrap"><table class="data"><thead><tr><th scope="col">When</th><th scope="col">Who</th><th scope="col">Action</th><th scope="col">Record</th><th scope="col">Change</th></tr></thead>
    <tbody>${info.rows.map(a => `<tr><td>${fmtDateTime(a.at)}</td><td>${esc(S.ix.user.get(a.user_id)?.full_name || 'System')}</td><td>${esc(a.action.replace(/_/g, ' '))}</td><td>${esc(what(S, a))}</td><td class="small">${esc(diff(S, a))}</td></tr>`).join('')}</tbody></table></div>${pager(info, 'audit')}` : emptyState('No changes logged yet.')}`;
  $('#au-t', el).onchange = e => { st.table = e.target.value; st.page = 1; render(App, el); };
  on(el, 'click', '[data-page]', (e, b) => { st.page = +b.dataset.page.split(':')[1]; render(App, el); });
  $('#au-x', el).onclick = () => exportCSV('audit-log', [
    { label: 'When', get: a => a.at }, { label: 'Who', get: a => S.ix.user.get(a.user_id)?.full_name || 'System' }, { label: 'Action', get: a => a.action },
    { label: 'Table', get: a => a.table_name }, { label: 'Record', get: a => what(S, a) }, { label: 'Old value', get: a => JSON.stringify(a.old_value) }, { label: 'New value', get: a => JSON.stringify(a.new_value) },
  ], rows);
}
