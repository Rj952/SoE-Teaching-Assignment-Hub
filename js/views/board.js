// Scheduler Board: table + calendar, UG / PG / Combined, filters, flags, overrides panel, reassignment list.
import { esc, $, $$, on, toast, modal, opt, field, statusBadge, flagChips, kpi, paged, pager, emptyState } from '../ui.js';
import {
  STATUS, STATUS_ORDER, SENDABLE, MODE, FTYPE, ROLE_TYPE, checkSection, sectionFlags, loadOf, facName, courseOf, termLabel,
  fmtDate, fmtDateTime, today, daysBetween, fullLeaveIn, overlaps, limitFor, sectionsOf, workingDaysSince,
} from '../rules.js';
import { exportCSV, exportXLSX, exportPDF, parseCSV } from '../export.js';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function sectionCols(S, { coordinator = false } = {}) {
  return [
    { label: 'Term', get: s => termLabel(S, s.term_id) },
    { label: 'Course code', get: s => courseOf(S, s).code },
    { label: 'Title', get: s => courseOf(S, s).title },
    { label: 'Section', get: s => s.section_no },
    { label: 'Level', get: s => courseOf(S, s).level },
    { label: 'Programme', get: s => S.ix.prog.get(courseOf(S, s).programme_id)?.code },
    { label: 'Credits', get: s => courseOf(S, s).credits },
    { label: 'Delivery mode', get: s => MODE[courseOf(S, s).delivery_mode] },
    { label: 'Faculty', get: s => s.faculty_id ? facName(S, s.faculty_id) : 'UNSTAFFED' },
    ...(coordinator ? [] : [{ label: 'Faculty type', get: s => FTYPE[S.ix.fac.get(s.faculty_id)?.type] || '' }]),
    { label: 'Day', get: s => s.day || '' },
    { label: 'Time', get: s => s.start_time ? `${s.start_time}-${s.end_time}` : '' },
    { label: 'Room / link', get: s => s.room_id ? S.ix.room.get(s.room_id)?.name : (s.online_link || '') },
    { label: 'Expected', get: s => s.expected_enrolment ?? '' },
    { label: 'Actual', get: s => s.actual_enrolment ?? '' },
    { label: 'Cap', get: s => s.cap ?? '' },
    { label: 'Status', get: s => STATUS[s.status]?.label },
    { label: 'Flags', get: s => sectionFlags(S, s, { coordinator }).map(f => f.label).join('; ') },
  ];
}

function filtered(App) {
  const S = App.S, st = App.state.board || (App.state.board = { tab: 'table', f: {} });
  const f = st.f;
  return S.sections.filter(s => {
    if (s.term_id !== App.term || s.status === 'withdrawn') return false;
    const c = courseOf(S, s);
    if (App.level !== 'ALL' && c.level !== App.level) return false;
    if (f.programme && c.programme_id !== f.programme) return false;
    if (f.mode && c.delivery_mode !== f.mode) return false;
    if (f.status && s.status !== f.status) return false;
    if (f.ftype && S.ix.fac.get(s.faculty_id)?.type !== f.ftype) return false;
    if (f.flagged && !sectionFlags(S, s).some(x => x.tone !== 'grey')) return false;
    if (f.leave && !(s.faculty_id && fullLeaveIn(S, s.faculty_id, s.term_id))) return false;
    if (f.q) {
      const hay = (c.code + ' ' + c.title + ' ' + facName(S, s.faculty_id)).toLowerCase();
      if (!hay.includes(f.q.toLowerCase())) return false;
    }
    return true;
  }).sort((a, b) => courseOf(S, a).code.localeCompare(courseOf(S, b).code) || a.section_no.localeCompare(b.section_no));
}

export function render(App, el) {
  const S = App.S;
  const st = App.state.board || (App.state.board = { tab: 'table', f: {} });
  const rows = filtered(App);
  const all = S.sections.filter(s => s.term_id === App.term && s.status !== 'withdrawn' && (App.level === 'ALL' || courseOf(S, s).level === App.level));
  const facIds = [...new Set(S.sections.filter(s => s.term_id === App.term && s.faculty_id).map(s => s.faculty_id))];
  const overFac = facIds.filter(id => loadOf(S, id, App.term).over);
  const readOnly = App.role === 'director';
  const myLevel = App.role === 'ug_scheduler' ? 'UG' : App.role === 'pg_scheduler' ? 'PG' : null;
  const progs = S.programmes.filter(p => App.level === 'ALL' || p.level === App.level);

  el.innerHTML = `
  <div class="toolbar">
    ${App.termSelect()}
    <div class="seg" role="group" aria-label="Level">
      ${['UG', 'PG', 'ALL'].map(l => `<button class="seg-btn" data-level="${l}" aria-pressed="${App.level === l}">${l === 'ALL' ? 'Combined' : l}</button>`).join('')}
    </div>
    <div class="toolbar-end">
      ${!readOnly ? `<button class="btn btn-primary" id="new-sec">New ${myLevel} section</button>
      <button class="btn" id="import-enrol">Import enrolment CSV</button>` : '<span class="muted small">Director view: read-only on assignments</span>'}
      <button class="btn" data-export="csv">CSV</button><button class="btn" data-export="xlsx">Excel</button><button class="btn" data-export="pdf">PDF</button>
    </div>
  </div>
  ${readOnly ? '' : `<p class="muted small">You see every UG and PG assignment. You can edit ${myLevel} sections only; the ${myLevel === 'UG' ? 'PG' : 'UG'} scheduler edits theirs.</p>`}
  <div class="kpis">
    ${kpi('Sections', all.length)}
    ${kpi('Unstaffed', all.filter(s => !s.faculty_id).length, all.some(s => !s.faculty_id) ? 'red' : '')}
    ${kpi('Faculty over limit', overFac.length, overFac.length ? 'red' : '', 'UG + PG combined')}
    ${kpi('Awaiting override', all.filter(s => s.status === 'pending_override').length, 'amber')}
    ${kpi('Needs reassignment', all.filter(s => s.needs_reassignment).length, all.some(s => s.needs_reassignment) ? 'red' : '')}
    ${kpi('Published', all.filter(s => s.status === 'published').length, 'blue')}
  </div>
  <div class="board-grid">
    <section class="panel board-main" aria-labelledby="secs-h">
      <div class="panel-head"><h2 id="secs-h">Sections</h2>
        <div class="tabs" role="tablist">
          <button role="tab" class="tab" aria-selected="${st.tab === 'table'}" data-tab="table">Table</button>
          <button role="tab" class="tab" aria-selected="${st.tab === 'cal'}" data-tab="cal">Calendar</button>
        </div></div>
      <form class="filters" id="filters" role="search" aria-label="Filter sections">
        <label class="inline-field"><span>Search</span><input type="search" name="q" value="${esc(st.f.q || '')}" placeholder="Code, title or lecturer"></label>
        <label class="inline-field"><span>Programme</span><select name="programme"><option value="">All</option>${progs.map(p => opt(p.id, p.code, st.f.programme)).join('')}</select></label>
        <label class="inline-field"><span>Mode</span><select name="mode"><option value="">All</option>${Object.entries(MODE).map(([k, v]) => opt(k, v, st.f.mode)).join('')}</select></label>
        <label class="inline-field"><span>Status</span><select name="status"><option value="">All</option>${STATUS_ORDER.map(k => opt(k, STATUS[k].label, st.f.status)).join('')}</select></label>
        <label class="inline-field"><span>Faculty type</span><select name="ftype"><option value="">All</option>${Object.entries(FTYPE).map(([k, v]) => opt(k, v, st.f.ftype)).join('')}</select></label>
        <label class="check"><input type="checkbox" name="flagged" ${st.f.flagged ? 'checked' : ''}> Flagged only</label>
        <label class="check"><input type="checkbox" name="leave" ${st.f.leave ? 'checked' : ''}> On leave</label>
      </form>
      <div id="board-body">${st.tab === 'table' ? tableHtml(App, rows) : calendarHtml(App, rows)}</div>
    </section>
    <aside class="board-side">
      ${overridePanel(App)}
      ${reassignPanel(App)}
    </aside>
  </div>`;

  on(el, 'click', '[data-level]', (e, b) => { App.level = b.dataset.level; App.state.page = {}; App.render(); });
  on(el, 'click', '[data-tab]', (e, b) => { st.tab = b.dataset.tab; App.render(); });
  const fm = $('#filters', el);
  fm.addEventListener('input', () => {
    const d = new FormData(fm);
    st.f = { q: d.get('q'), programme: d.get('programme'), mode: d.get('mode'), status: d.get('status'), ftype: d.get('ftype'), flagged: !!d.get('flagged'), leave: !!d.get('leave') };
    App.state.page = {};
    $('#board-body', el).innerHTML = st.tab === 'table' ? tableHtml(App, filtered(App)) : calendarHtml(App, filtered(App));
  });
  fm.addEventListener('submit', e => e.preventDefault());
  on(el, 'click', '[data-page]', (e, b) => { const [id, p] = b.dataset.page.split(':'); (App.state.page ||= {})[id] = +p; $('#board-body', el).innerHTML = tableHtml(App, filtered(App)); });
  on(el, 'click', '[data-edit]', (e, b) => sectionDialog(App, S.ix.sec.get(b.dataset.edit)));
  on(el, 'click', '[data-view]', (e, b) => sectionDialog(App, S.ix.sec.get(b.dataset.view), { readOnly: true }));
  on(el, 'click', '[data-ovr]', (e, b) => overrideDialog(App, S.ix.sec.get(b.dataset.ovr)));
  on(el, 'click', '[data-more]', (e, b) => moreInfoDialog(App, S.ix.override.get(b.dataset.more)));
  const ns = $('#new-sec', el); if (ns) ns.onclick = () => sectionDialog(App, null);
  const ie = $('#import-enrol', el); if (ie) ie.onclick = () => importDialog(App);
  on(el, 'click', '[data-export]', (e, b) => {
    const cols = sectionCols(S); const rows = filtered(App); const name = `sections-${App.term}-${App.level}`;
    if (b.dataset.export === 'csv') exportCSV(name, cols, rows);
    else if (b.dataset.export === 'xlsx') exportXLSX(name, cols, rows, 'Sections');
    else exportPDF('Teaching assignments', cols, rows, `${termLabel(S, App.term)} · ${App.level === 'ALL' ? 'UG + PG' : App.level}`);
  });
}

function tableHtml(App, rows) {
  const S = App.S;
  if (!rows.length) return emptyState('No sections match these filters.');
  const info = paged(rows, App.state.page?.secs || 1);
  return `<div class="table-wrap"><table class="data">
    <caption class="sr-only">Sections for ${esc(termLabel(S, App.term))}</caption>
    <thead><tr><th scope="col">Course</th><th scope="col">Lecturer</th><th scope="col">Day / time</th><th scope="col">Room / link</th><th scope="col">Enrol / cap</th><th scope="col">Status</th><th scope="col">Flags</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead>
    <tbody>${info.rows.map(s => {
      const c = courseOf(S, s); const L = s.faculty_id ? loadOf(S, s.faculty_id, s.term_id) : null;
      const flags = sectionFlags(S, s);
      const canEdit = App.canEditLevel(c.level);
      const rowTone = flags.some(f => f.tone === 'red') ? 'row-red' : flags.some(f => f.tone === 'amber') ? 'row-amber' : L?.onLeave ? 'row-grey' : '';
      return `<tr class="${rowTone}">
        <td class="c-course"><span class="code">${esc(c.code)}</span> <span class="lvl lvl-${c.level}">${c.level}</span><br><span class="small">${esc(c.title)} · Sec ${esc(s.section_no)}</span></td>
        <td>${s.faculty_id ? `${esc(facName(S, s.faculty_id))}<br><span class="small muted">${L.count}/${L.limit} courses · ${FTYPE[S.ix.fac.get(s.faculty_id)?.type] || ''}</span>` : '<span class="unstaffed">Unstaffed</span>' + (s.suggested_faculty_id ? `<br><span class="small muted">Suggested: ${esc(facName(S, s.suggested_faculty_id))}</span>` : '')}</td>
        <td class="nowrap">${s.day ? `${s.day}<br>${s.start_time}-${s.end_time}` : '<span class="muted">Not set</span>'}</td>
        <td>${s.room_id ? esc(S.ix.room.get(s.room_id)?.name) : s.online_link ? '<span class="pill-online">Online</span>' : '<span class="muted">Not set</span>'}</td>
        <td>${s.actual_enrolment ?? s.expected_enrolment ?? '-'} / ${s.cap ?? '-'}${s.actual_enrolment == null ? '<span class="small muted"> exp.</span>' : ''}</td>
        <td>${statusBadge(s.status)}</td>
        <td class="flags-cell">${flagChips(flags)}</td>
        <td class="actions">${canEdit ? `<button class="btn btn-sm" data-edit="${s.id}" aria-label="Edit ${esc(c.code)} section ${esc(s.section_no)}">Edit</button>` : `<button class="btn btn-sm btn-ghost" data-view="${s.id}" aria-label="View ${esc(c.code)} section ${esc(s.section_no)}">View</button>`}
          ${canEdit && L?.over && !s.override_approved && ((s.status === 'pending_override' && !s.override_id) || s.status === 'drafted') ? `<button class="btn btn-sm btn-danger" data-ovr="${s.id}">Request Director Override</button>` : ''}</td>
      </tr>`;
    }).join('')}</tbody></table></div>${pager(info, 'secs')}`;
}

// Weekly calendar + leave strip for the term.
function calendarHtml(App, rows) {
  const S = App.S; const term = S.ix.term.get(App.term);
  const hours = []; for (let h = 8; h <= 21; h++) hours.push(h);
  const timed = rows.filter(s => s.day && s.start_time);
  const toPx = t => { const [h, m] = t.split(':').map(Number); return (h - 8) * 44 + m / 60 * 44; };
  const cols = DAYS.map(d => {
    const list = timed.filter(s => s.day === d);
    // lane assignment so overlapping chips sit side by side
    const lanes = []; const placed = list.sort((a, b) => a.start_time.localeCompare(b.start_time)).map(s => {
      let lane = lanes.findIndex(end => end <= s.start_time); if (lane < 0) { lane = lanes.length; lanes.push(s.end_time); } else lanes[lane] = s.end_time;
      return { s, lane };
    });
    const n = Math.max(1, lanes.length);
    return `<div class="cal-col" role="group" aria-label="${d}"><div class="cal-day">${d}</div><div class="cal-body" style="height:${hours.length * 44}px">
      ${placed.map(({ s, lane }) => {
        const c = courseOf(S, s); const flags = sectionFlags(S, s); const L = s.faculty_id ? loadOf(S, s.faculty_id, s.term_id) : null;
        const tone = L?.onLeave || s.needs_reassignment ? 'grey' : flags.some(f => f.tone === 'red') ? 'red' : flags.some(f => f.tone === 'amber') ? 'amber' : c.level === 'UG' ? 'ug' : 'pg';
        return `<button class="cal-chip chip-${tone}" style="top:${toPx(s.start_time)}px;height:${toPx(s.end_time) - toPx(s.start_time) - 2}px;left:${lane / n * 100}%;width:${100 / n}%" data-${App.canEditLevel(c.level) ? 'edit' : 'view'}="${s.id}">
          <b>${esc(c.code)}</b> ${esc(s.section_no)}<span>${esc(facName(S, s.faculty_id) || 'Unstaffed')}</span><span>${s.start_time}-${s.end_time}</span></button>`;
      }).join('')}</div></div>`;
  }).join('');
  const untimed = rows.filter(s => !s.day || !s.start_time);
  // Leave strip: grey blocks for full leave and partial release overlapping the term
  const span = daysBetween(term.start_date, term.end_date) || 1;
  const lv = S.leave.filter(l => l.status === 'approved' && overlaps(l.start_date, l.end_date, term.start_date, term.end_date));
  const strip = lv.length ? lv.map(l => {
    const a = Math.max(0, daysBetween(term.start_date, l.start_date)), b = Math.min(span, daysBetween(term.start_date, l.end_date));
    return `<div class="leave-row"><span class="leave-name">${esc(facName(S, l.faculty_id))}</span><div class="leave-track">
      <div class="leave-block ${l.is_full ? '' : 'leave-partial'}" style="left:${a / span * 100}%;width:${Math.max(2, (b - a) / span * 100)}%">${l.is_full ? 'Unavailable' : `Partial release (${l.courses_released})`} · ${fmtDate(l.start_date)} to ${fmtDate(l.end_date)}</div></div></div>`;
  }).join('') : '<p class="muted small">No leave during this term.</p>';
  return `<div class="cal-legend small"><span class="chip-ug lg">UG</span><span class="chip-pg lg">PG</span><span class="chip-red lg">Conflict / over limit</span><span class="chip-amber lg">Warning</span><span class="chip-grey lg">Lecturer unavailable</span></div>
    <div class="cal"><div class="cal-hours">${hours.map(h => `<div>${String(h).padStart(2, '0')}:00</div>`).join('')}</div>${cols}</div>
    ${untimed.length ? `<p class="small"><b>No day/time yet:</b> ${untimed.map(s => esc(courseOf(S, s).code + ' ' + s.section_no)).join(', ')}</p>` : ''}
    <h3 class="h3">Leave and release during ${esc(termLabel(S, App.term))}</h3><div class="leave-strip">${strip}</div>`;
}

function overridePanel(App) {
  const S = App.S;
  const list = S.overrides.filter(o => o.term_id === App.term).sort((a, b) => b.requested_at.localeCompare(a.requested_at));
  return `<section class="panel" aria-labelledby="ovr-h"><h2 id="ovr-h">Override requests</h2>
    ${list.length ? `<ul class="stack">${list.map(o => {
      const s = S.ix.sec.get(o.section_ids[0]); const c = s ? courseOf(S, s) : {};
      const can = s && App.canEditLevel(c.level);
      return `<li class="ovr ovr-${o.status}"><div><b>${esc(facName(S, o.faculty_id))}</b> · ${esc(c.code || '')} ${esc(s?.section_no || '')}</div>
        <div class="small">${o.course_count} courses (limit ${o.course_limit}) · ${esc(ROLE_TYPE[o.role_type])}</div>
        <div class="small"><span class="ovr-st">${esc({ pending: 'Pending', approved: 'Approved', declined: 'Declined', more_info: 'More info needed' }[o.status])}</span>
        ${o.status === 'pending' ? ` · ${workingDaysSince(o.requested_at)} working days` : ''}</div>
        ${o.director_comment ? `<div class="small quote">Director: “${esc(o.director_comment)}”</div>` : ''}
        ${o.status === 'more_info' && can ? `<button class="btn btn-sm" data-more="${o.id}">Add information</button>` : ''}</li>`;
    }).join('')}</ul>` : '<p class="muted small">No override requests this term.</p>'}</section>`;
}

function reassignPanel(App) {
  const S = App.S;
  const list = S.sections.filter(s => s.term_id === App.term && s.needs_reassignment && s.status !== 'withdrawn');
  return `<section class="panel" aria-labelledby="re-h"><h2 id="re-h">Needs reassignment</h2>
    ${list.length ? `<ul class="stack">${list.map(s => {
      const c = courseOf(S, s);
      return `<li><b>${esc(c.code)} ${esc(s.section_no)}</b> <span class="lvl lvl-${c.level}">${c.level}</span><div class="small">${esc(facName(S, s.faculty_id))} is unavailable (leave).</div>
      ${App.canEditLevel(c.level) ? `<button class="btn btn-sm btn-primary" data-edit="${s.id}">Reassign</button>` : ''}</li>`;
    }).join('')}</ul>` : '<p class="muted small">Nothing to reassign.</p>'}</section>`;
}

// ---------------------------------------------------------------- dialogs
export async function sectionDialog(App, s, { readOnly = false } = {}) {
  const S = App.S;
  const myLevel = App.role === 'ug_scheduler' ? 'UG' : 'PG';
  const isNew = !s;
  const termId = s ? s.term_id : App.term;
  const courses = S.courses.filter(c => isNew ? c.level === myLevel : true).sort((a, b) => a.code.localeCompare(b.code));
  const c = s ? courseOf(S, s) : null;
  const facOpts = S.faculty.filter(f => f.active).sort((a, b) => a.full_name.localeCompare(b.full_name)).map(f => {
    const L = loadOf(S, f.id, termId);
    const note = L.onLeave ? 'ON LEAVE, cannot assign' : `${L.count}/${L.limit} courses${L.released ? ' (partial release)' : ''}${L.high ? ', high workload' : ''}`;
    return `<option value="${f.id}" ${s?.faculty_id === f.id ? 'selected' : ''} ${L.onLeave && s?.faculty_id !== f.id ? 'disabled' : ''}>${esc(f.full_name)} · ${FTYPE[f.type]} · ${note}</option>`;
  }).join('');
  const comments = s ? S.comments.filter(x => x.section_id === s.id).sort((a, b) => a.at.localeCompare(b.at)) : [];
  const ack = s?.acknowledged_warnings || [];
  const statusOpts = ['requested', 'drafted', 'pending_override', 'sent', 'acknowledged', 'queried', 'room_confirmed', 'published', 'withdrawn'];
  const body = `
    ${s ? `<p class="small muted">Submitted ${fmtDateTime(s.submitted_at)} by ${esc(S.ix.user.get(s.submitted_by)?.full_name || 'scheduler')} · ${esc(termLabel(S, termId))}</p>` : ''}
    <fieldset ${readOnly ? 'disabled' : ''} class="grid2">
      ${field('Course', `<select name="course_id" required>${courses.map(x => opt(x.id, `${x.code} ${x.title} (${x.level}, ${MODE[x.delivery_mode]})`, s?.course_id)).join('')}</select>`)}
      ${field('Term', `<select name="term_id">${App.activeTerms().map(t => opt(t.id, termLabel(S, t.id), termId)).join('')}</select>`)}
      ${field('Section', `<input name="section_no" value="${esc(s?.section_no || 'A')}" required maxlength="4">`)}
      ${field('Lecturer', `<select name="faculty_id"><option value="">Unstaffed</option>${facOpts}</select>`, 'Load shown is UG + PG combined for this term.')}
      ${field('Day', `<select name="day"><option value="">Not set</option>${DAYS.map(d => opt(d, d, s?.day)).join('')}</select>`)}
      <div class="grid2 tight">${field('Start', `<input type="time" name="start_time" value="${esc(s?.start_time || '')}">`)}${field('End', `<input type="time" name="end_time" value="${esc(s?.end_time || '')}">`)}</div>
      ${field('Room', `<select name="room_id"><option value="">None / online</option>${S.rooms.map(r => opt(r.id, `${r.name} (${r.capacity})`, s?.room_id)).join('')}</select>`)}
      ${field('Online link', `<input type="url" name="online_link" value="${esc(s?.online_link || '')}" placeholder="https://">`)}
      <div class="grid3 tight">${field('Expected', `<input type="number" min="0" name="expected_enrolment" value="${esc(s?.expected_enrolment ?? '')}">`)}${field('Actual', `<input type="number" min="0" name="actual_enrolment" value="${esc(s?.actual_enrolment ?? '')}">`)}${field('Cap', `<input type="number" min="0" name="cap" value="${esc(s?.cap ?? '')}">`)}</div>
      ${field('Status', `<select name="status">${statusOpts.map(k => opt(k, STATUS[k].label, s?.status || 'drafted')).join('')}</select>`, 'Over-limit assignments cannot move past "Pending Director Override" until approved.')}
      ${field('Notes', `<textarea name="notes" rows="2">${esc(s?.notes || '')}</textarea>`)}
    </fieldset>
    ${s?.suggested_faculty_id ? `<p class="small">Coordinator suggested: <b>${esc(facName(S, s.suggested_faculty_id))}</b></p>` : ''}
    ${s && s.faculty_id ? loadSummary(S, s.faculty_id, termId) : ''}
    ${ack.length ? `<details><summary>Acknowledged warnings (${ack.length})</summary><ul class="small">${ack.map(a => `<li>${esc(a.msg)} · ${esc(S.ix.user.get(a.by)?.full_name || '')} ${fmtDateTime(a.at)}</li>`).join('')}</ul></details>` : ''}
    ${s ? `<h3 class="h3">Thread with coordinator</h3>${dmButtons(App, s)}${commentsHtml(S, comments)}
      ${!readOnly || App.role === 'director' ? `<label class="field"><span class="field-label">Reply</span><textarea name="reply" rows="2"></textarea></label>` : ''}` : ''}`;
  const actions = readOnly
    ? [{ label: 'Close', value: 'close' }, ...(App.role === 'director' ? [{ label: 'Post reply', value: 'reply', primary: true }] : [])]
    : [{ label: 'Cancel', value: 'cancel', noValidate: true }, ...(s ? [{ label: 'Post reply only', value: 'reply', noValidate: true }] : []), { label: 'Save', value: 'save', primary: true }];
  const r = await modal({ title: s ? `${c.code} Section ${s.section_no}: ${c.title}` : 'New section', body, wide: true, actions,
    onOpen: api => api.el.addEventListener('click', e => {
      const b = e.target.closest('[data-dm-coord]'); if (!b) return;
      App.state.msg = { with: b.dataset.dmCoord, about: b.dataset.dmfac || '' }; api.el.close('cancel'); App.go('messages');
    }) });
  if (r.value === 'reply' && r.data.reply?.trim()) { await App.be.addComment(s.id, 'comment', r.data.reply.trim()); toast('Reply posted.'); return App.refresh(); }
  if (r.value !== 'save') return;
  const d = r.data;
  if (s && d.reply?.trim()) await App.be.addComment(s.id, 'comment', d.reply.trim());
  const row = {
    ...(s ? { id: s.id } : {}), course_id: d.course_id, term_id: d.term_id, section_no: d.section_no.trim().toUpperCase(),
    faculty_id: d.faculty_id || null, day: d.day || null, start_time: d.start_time || null, end_time: d.end_time || null,
    room_id: d.room_id || null, online_link: d.online_link || null, status: d.status, notes: d.notes,
    expected_enrolment: d.expected_enrolment === '' ? null : +d.expected_enrolment,
    actual_enrolment: d.actual_enrolment === '' ? null : +d.actual_enrolment, cap: d.cap === '' ? null : +d.cap,
    override_approved: s && d.faculty_id === s.faculty_id ? s.override_approved : false,
  };
  if (!s && S.sections.some(x => x.course_id === row.course_id && x.term_id === row.term_id && x.section_no === row.section_no)) {
    toast('That section already exists for this term.', 'error'); return;
  }
  await saveWithChecks(App, row, s);
}

function loadSummary(S, fid, termId) {
  const L = loadOf(S, fid, termId);
  return `<div class="load-mini ${L.over ? 'is-red' : L.high ? 'is-amber' : ''}"><b>${esc(facName(S, fid))}</b> · ${esc(termLabel(S, termId))}:
    ${L.count}/${L.limit} courses (UG ${L.ug}, PG ${L.pg})${L.released ? `, partial release of ${L.released}` : ''} ·
    ${L.duty.sup.length} supervisees, ${L.duty.duties.length} duties = ${L.duty.unset ? 'weightings not set' : L.duty.credit + ' course-equivalents'} ·
    total ${L.total}${L.threshold != null && L.threshold !== '' ? ` (threshold ${L.threshold})` : ''}</div>`;
}

// "Message coordinator": a private message to the programme's coordinator(s), outside the section thread.
function dmButtons(App, s) {
  if (!['ug_scheduler', 'pg_scheduler', 'director'].includes(App.role)) return '';
  const S = App.S; const c = courseOf(S, s);
  const ids = S.programme_coordinators.filter(p => p.programme_id === c.programme_id).map(p => p.user_id).filter(id => id !== S.me.id && S.ix.user.get(id)?.active !== false);
  if (!ids.length) return '';
  return `<p class="small">The thread below is shared on this section. For a private message: ${ids.map(id => `<button type="button" class="btn btn-sm btn-ghost" data-dm-coord="${id}" data-dmfac="${s.faculty_id || ''}">Message ${esc(S.ix.user.get(id)?.full_name || 'coordinator')}</button>`).join(' ')}</p>`;
}

export function commentsHtml(S, comments) {
  if (!comments.length) return '<p class="muted small">No messages yet.</p>';
  return `<ul class="thread">${comments.map(m => `<li class="${m.kind === 'change_request' ? 'cr' : ''}"><span class="small"><b>${esc(S.ix.user.get(m.author_user_id)?.full_name || 'User')}</b> · ${fmtDateTime(m.at)}${m.kind === 'change_request' ? ' · <span class="flag flag-amber">Change request</span>' : ''}</span><p>${esc(m.body)}</p></li>`).join('')}</ul>`;
}

// Runs every conflict check; blocks, routes to override, or asks to acknowledge warnings.
export async function saveWithChecks(App, row, original) {
  const S = App.S;
  const probe = { ...row, id: row.id || '__new__' };
  const chk = checkSection(S, probe);
  const facChanged = !original || original.faculty_id !== row.faculty_id || original.term_id !== row.term_id;
  if (chk.block && facChanged) {
    await modal({ title: 'Cannot assign: lecturer on approved leave', body: `<p class="block-msg" role="alert">${esc(chk.block)}</p><p>Choose another lecturer. Leave blocks cannot be overridden by anyone.</p>`, actions: [{ label: 'OK', value: 'ok', primary: true }] });
    return;
  }
  let needOverride = false;
  if (chk.overLimit && row.faculty_id) {
    const go = await modal({
      title: 'Over the course limit', body: `<p class="block-msg">${esc(facName(S, row.faculty_id))} would teach <b>${chk.overLimit.count}</b> courses this term (UG + PG combined) against a limit of <b>${chk.overLimit.limit}</b>${chk.overLimit.released ? ` (reduced by a partial release of ${chk.overLimit.released})` : ''}.</p>
      <p>You can keep this assignment only as <b>Pending Director Override</b>. It cannot be sent to faculty or published until the Director approves.</p>`,
      actions: [{ label: 'Cancel', value: 'cancel' }, { label: 'Request Director Override', value: 'ovr', primary: true }],
    });
    if (go.value !== 'ovr') return;
    needOverride = true;
    if (SENDABLE.includes(row.status)) row.status = 'drafted';
  }
  if (chk.warnings.length) {
    const r = await modal({
      title: 'Check these warnings', body: `<ul class="warn-list">${chk.warnings.map((w, i) => `<li><label class="check"><input type="checkbox" name="w${i}" required> ${esc(w.msg)}</label></li>`).join('')}</ul>
      <p class="small">Tick each warning to acknowledge it and continue. Your acknowledgement is recorded in the audit log.</p>`,
      actions: [{ label: 'Go back', value: 'cancel', noValidate: true }, { label: 'Acknowledge and save', value: 'ok', primary: true }],
      onOpen: api => api.setValidator((v, form) => [...form.querySelectorAll('input[type=checkbox]')].every(x => x.checked) ? null : 'Tick every warning to continue.'),
    });
    if (r.value !== 'ok') return;
  }
  try {
    const saved = await App.be.saveSection(row, { ack: chk.warnings });
    if (needOverride) { App.S = await App.be.load(); await overrideDialog(App, App.S.ix.sec.get(saved.id), true); }
    toast(needOverride ? 'Saved as Pending Director Override.' : 'Section saved.');
    await App.refresh();
  } catch (e) { toast(e.message, 'error'); }
}

export async function overrideDialog(App, s, afterSave = false) {
  const S = App.S; const L = loadOf(S, s.faculty_id, s.term_id); const c = courseOf(S, s);
  const r = await modal({
    title: 'Request Director Override',
    body: `<p><b>${esc(facName(S, s.faculty_id))}</b> · ${esc(c.code)} Section ${esc(s.section_no)} · ${esc(termLabel(S, s.term_id))}</p>
      ${loadSummary(S, s.faculty_id, s.term_id)}
      ${field('Nature of the additional role', `<select name="role_type" required><option value="">Choose…</option>${Object.entries(ROLE_TYPE).map(([k, v]) => opt(k, v, '')).join('')}</select>`)}
      ${field('Reason (required)', '<textarea name="reason" rows="3" required></textarea>', 'The Director sees this with the full semester load, supervision, duties and leave.')}`,
    actions: [{ label: afterSave ? 'Skip for now' : 'Cancel', value: 'cancel', noValidate: true }, { label: 'Send to Director', value: 'send', primary: true }],
    onOpen: api => api.setValidator((v, form) => (!form.role_type.value ? 'Choose the nature of the additional role.' : !form.reason.value.trim() ? 'Give a reason.' : null)),
  });
  if (r.value !== 'send') { if (afterSave) toast('Saved as Pending Director Override. Send the request from the board when ready.', 'warn'); return; }
  try { await App.be.requestOverride(s.id, r.data.reason, r.data.role_type); toast('Override request sent to the Director.'); if (!afterSave) await App.refresh(); }
  catch (e) { toast(e.message, 'error'); }
}

async function moreInfoDialog(App, o) {
  const r = await modal({
    title: 'Add information for the Director',
    body: `<p class="quote">Director asked: “${esc(o.director_comment || '')}”</p>${field('Updated reason', `<textarea name="reason" rows="4" required>${esc(o.reason)}</textarea>`)}`,
    actions: [{ label: 'Cancel', value: 'cancel', noValidate: true }, { label: 'Send back to Director', value: 'send', primary: true }],
  });
  if (r.value !== 'send') return;
  await App.be.updateOverrideReason(o.id, r.data.reason); toast('Sent back to the Director.'); App.refresh();
}

async function importDialog(App) {
  const r = await modal({
    title: 'Import enrolment numbers',
    body: `<p>Upload a CSV exported from the student records system with these columns:</p>
      <pre class="code-block">course_code,section_no,term_id,actual_enrolment
PRI1101,A,2026-27-S1,41</pre>
      ${field('CSV file', '<input type="file" name="file" accept=".csv,text/csv" required>')}
      <p class="small muted">Only sections at your level are updated. Every change is logged.</p>`,
    actions: [{ label: 'Cancel', value: 'cancel', noValidate: true }, { label: 'Import', value: 'go', primary: true }],
  });
  if (r.value !== 'go') return;
  const file = r.form.file.files[0]; if (!file) return;
  const rows = parseCSV(await file.text());
  const rep = await App.be.importEnrolment(rows);
  toast(`Updated ${rep.updated} section${rep.updated === 1 ? '' : 's'}. Skipped ${rep.skipped.length}.`, rep.skipped.length ? 'warn' : 'ok');
  App.refresh();
}

export async function weeklyDigest(App) {
  const S = App.S; const t = App.term;
  const secs = S.sections.filter(s => s.term_id === t && s.status !== 'withdrawn');
  const fac = [...new Set(secs.filter(s => s.faculty_id).map(s => s.faculty_id))];
  const stalled = S.contracts.filter(c => c.status !== 'signed' && c.due_date && c.due_date < today());
  const lines = [
    `Unstaffed sections: ${secs.filter(s => !s.faculty_id).length}`,
    `Faculty over the course limit: ${fac.filter(f => loadOf(S, f, t).over).length}`,
    `High total workload: ${fac.filter(f => loadOf(S, f, t).high).length}`,
    `Pending override requests: ${S.overrides.filter(o => o.term_id === t && o.status === 'pending').length}`,
    `Needs reassignment (leave): ${secs.filter(s => s.needs_reassignment).length}`,
    `Queried by faculty: ${secs.filter(s => s.status === 'queried').length}`,
    `Stalled / overdue contracts: ${stalled.length}`,
    `Published: ${secs.filter(s => s.status === 'published').length} of ${secs.length}`,
  ];
  await modal({ title: `Weekly digest · ${termLabel(S, t)}`, body: `<ul class="digest">${lines.map(l => `<li>${esc(l)}</li>`).join('')}</ul><p class="small muted">In the live system this digest is emailed every Monday (scheduled database job).</p>` });
}
