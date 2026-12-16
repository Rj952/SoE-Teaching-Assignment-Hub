// Room Grid: weekly room-by-time view; online sections listed apart; unavailable lecturers shaded.
import { esc, $, on, emptyState } from '../ui.js';
import { courseOf, facName, timeClash, fullLeaveIn, termLabel } from '../rules.js';
import { sectionDialog } from './board.js';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export function render(App, el) {
  const S = App.S; const st = App.state.rooms || (App.state.rooms = { day: 'Mon' });
  const secs = S.sections.filter(s => s.term_id === App.term && s.status !== 'withdrawn');
  const hours = []; for (let h = 8; h <= 21; h++) hours.push(h);
  const day = secs.filter(s => s.day === st.day && s.room_id);
  const toCol = t => { const [h, m] = t.split(':').map(Number); return (h - 8) * 2 + (m >= 30 ? 1 : 0) + 2; };
  const online = secs.filter(s => !s.room_id && s.online_link);
  el.innerHTML = `<div class="toolbar">${App.termSelect()}
    <div class="seg" role="group" aria-label="Day">${DAYS.map(d => `<button class="seg-btn" data-day="${d}" aria-pressed="${st.day === d}">${d}</button>`).join('')}</div></div>
    <section class="panel"><h2>Rooms on ${st.day} · ${esc(termLabel(S, App.term))}</h2>
    <div class="room-grid" style="grid-template-columns: 12rem repeat(${hours.length * 2}, minmax(1.6rem,1fr))" role="table" aria-label="Room bookings by time">
      <div class="rg-h" role="columnheader">Room</div>${hours.map(h => `<div class="rg-h" role="columnheader" style="grid-column: span 2">${String(h).padStart(2, '0')}:00</div>`).join('')}
      ${S.rooms.map((r, i) => {
        const rs = day.filter(s => s.room_id === r.id);
        return `<div class="rg-room" role="rowheader" style="grid-row:${i + 2}"><b>${esc(r.name)}</b><span class="small">${r.capacity} seats</span></div>
        ${rs.map(s => {
          const c = courseOf(S, s); const clash = rs.some(o => o.id !== s.id && timeClash(o, s)); const small = Math.max(s.cap || 0, s.expected_enrolment || 0) > r.capacity;
          const away = s.faculty_id && fullLeaveIn(S, s.faculty_id, s.term_id);
          return `<button class="rg-chip ${clash ? 'chip-red' : small ? 'chip-amber' : away ? 'chip-grey' : c.level === 'UG' ? 'chip-ug' : 'chip-pg'}" style="grid-row:${i + 2};grid-column:${toCol(s.start_time)} / ${toCol(s.end_time)}" data-${App.canEditLevel(c.level) ? 'edit' : 'view'}="${s.id}" title="${esc(`${c.code} ${s.section_no} · ${facName(S, s.faculty_id) || 'Unstaffed'} · ${s.start_time}-${s.end_time}`)}">
            <b>${esc(c.code)}</b> ${esc(s.section_no)}${clash ? ' · DOUBLE-BOOKED' : small ? ' · too small' : away ? ' · Unavailable' : ''}</button>`;
        }).join('')}`;
      }).join('')}
    </div>
    <p class="small muted">Red: room double-booked · Amber: room smaller than the section · Grey: lecturer unavailable (leave).</p></section>
    <section class="panel"><h2>Online sections (${online.length})</h2>${online.length ? `<ul class="cols3">${online.map(s => `<li><b>${esc(courseOf(S, s).code)} ${esc(s.section_no)}</b> · ${esc(s.day || '')} ${esc(s.start_time || '')} · ${esc(facName(S, s.faculty_id) || 'Unstaffed')}</li>`).join('')}</ul>` : emptyState('No online sections.')}</section>`;
  on(el, 'click', '[data-day]', (e, b) => { st.day = b.dataset.day; render(App, el); });
  on(el, 'click', '[data-edit]', (e, b) => sectionDialog(App, S.ix.sec.get(b.dataset.edit)));
  on(el, 'click', '[data-view]', (e, b) => sectionDialog(App, S.ix.sec.get(b.dataset.view), { readOnly: true }));
}
