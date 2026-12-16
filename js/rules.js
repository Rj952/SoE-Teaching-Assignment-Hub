// Load calculations and conflict checks. Mirrors the SQL functions in supabase/migrations.

export const STATUS = {
  requested: { n: '1', label: 'Requested by Coordinator' },
  drafted: { n: '2', label: 'Drafted by Scheduler' },
  pending_override: { n: '2a', label: 'Pending Director Override' },
  sent: { n: '3', label: 'Sent to Faculty' },
  acknowledged: { n: '4', label: 'Acknowledged by Faculty' },
  queried: { n: '4', label: 'Queried by Faculty' },
  room_confirmed: { n: '6', label: 'Room / link confirmed' },
  published: { n: '7', label: 'Published / Final' },
  withdrawn: { n: '-', label: 'Withdrawn' },
};
export const STATUS_ORDER = ['requested', 'drafted', 'pending_override', 'sent', 'acknowledged', 'queried', 'room_confirmed', 'published'];
export const SENDABLE = ['sent', 'acknowledged', 'queried', 'room_confirmed', 'published'];
export const MODE = { face_to_face: 'Face-to-face', online: 'Online', blended: 'Blended' };
export const FTYPE = { full_time: 'Full-time', part_time: 'Part-time', adjunct: 'Adjunct' };
export const ROLE_TYPE = {
  staffing_shortage: 'Staffing shortage', specialist_expertise: 'Specialist expertise',
  overload_pay: 'Overload pay', temporary_cover: 'Temporary cover', other: 'Other',
};
export const LEAVE_TYPE = {
  sabbatical: 'Sabbatical', study: 'Study leave', research_release: 'Research release', secondment: 'Secondment',
  vacation: 'Vacation leave', sick: 'Sick leave', other: 'Other approved leave', partial_release: 'Partial release',
};

export function today() {
  const q = new URLSearchParams(location.search).get('today');
  return q || new Date().toISOString().slice(0, 10);
}
export const overlaps = (a1, a2, b1, b2) => a1 <= b2 && a2 >= b1;
export const daysBetween = (a, b) => Math.round((new Date(b) - new Date(a)) / 864e5);
export function workingDaysSince(iso, to = today()) {
  let n = 0; const d = new Date(iso.slice(0, 10)); const end = new Date(to);
  d.setDate(d.getDate() + 1);
  for (; d <= end; d.setDate(d.getDate() + 1)) if (d.getDay() % 6 !== 0) n++;
  return n;
}

// Index helpers on a scope
export function index(S) {
  const by = (arr, k = 'id') => new Map((arr || []).map(x => [x[k], x]));
  S.ix = {
    term: by(S.terms), year: by(S.academic_years), prog: by(S.programmes), course: by(S.courses), room: by(S.rooms),
    fac: by(S.faculty), user: by(S.users), sec: by(S.sections), leavePriv: by(S.leave_private, 'leave_id'),
    contractBySec: new Map(), secByTermFac: new Map(), override: by(S.overrides),
  };
  for (const c of S.contracts || []) for (const sid of c.section_ids || []) S.ix.contractBySec.set(sid, c);
  for (const s of S.sections) {
    if (!s.faculty_id || s.status === 'withdrawn') continue;
    const k = s.term_id + '|' + s.faculty_id;
    if (!S.ix.secByTermFac.has(k)) S.ix.secByTermFac.set(k, []);
    S.ix.secByTermFac.get(k).push(s);
  }
  return S;
}

export const facName = (S, id) => {
  if (!id) return '';
  const f = S.ix.fac.get(id) || (S.facultyNames || []).find(x => x.id === id);
  return f ? f.full_name : 'Assigned lecturer';
};
export const courseOf = (S, s) => S.ix.course.get(s.course_id) || {};
export const levelOf = (S, s) => courseOf(S, s).level;

export function approvedLeave(S, fid, term) {
  const t = typeof term === 'string' ? S.ix.term.get(term) : term;
  return (S.leave || []).filter(l => l.faculty_id === fid && l.status === 'approved' && overlaps(l.start_date, l.end_date, t.start_date, t.end_date));
}
export const fullLeaveIn = (S, fid, term) => approvedLeave(S, fid, term).find(l => l.is_full) || null;
export const releasedIn = (S, fid, term) => approvedLeave(S, fid, term).filter(l => !l.is_full).reduce((a, l) => a + (l.courses_released || 0), 0);
export const limitFor = (S, fid, term) => Math.max(0, S.settings.course_limit - releasedIn(S, fid, term));
export const sectionsOf = (S, fid, term) => S.ix.secByTermFac.get(term + '|' + fid) || [];

export function weightFor(S, dtype, ayId) {
  const ws = (S.duty_weightings || []).filter(w => w.duty_type === dtype && w.effective_academic_year <= ayId)
    .sort((a, b) => b.effective_academic_year.localeCompare(a.effective_academic_year));
  return ws.length ? ws[0].value : null;
}
const supType = s => 'sup_' + (s.level === 'UG project' ? 'ug' : s.level.toLowerCase()) + '_' + s.role;

export function dutiesFor(S, fid, termId) {
  const t = S.ix.term.get(termId);
  const sup = (S.supervision || []).filter(s => s.faculty_id === fid && ['active', 'writing_up'].includes(s.student_status) &&
    overlaps(s.start_date || t.start_date, s.expected_completion || t.end_date, t.start_date, t.end_date));
  const duties = (S.duties || []).filter(d => d.faculty_id === fid && d.status === 'approved' &&
    (d.term_id === termId || (!d.term_id && d.academic_year_id === t.academic_year_id)));
  let credit = 0, unset = false;
  const items = [];
  for (const s of sup) {
    const w = weightFor(S, supType(s), t.academic_year_id);
    if (w == null) unset = true; else credit += +w;
    items.push({ kind: 'supervision', label: `${s.level} ${s.role === 'main' ? 'main ' : 'co-'}supervisor (${s.student_ref}, ${s.student_status.replace('_', ' ')})`, w, rec: s });
  }
  for (const d of duties) {
    const w = weightFor(S, d.duty_type, t.academic_year_id);
    if (w == null) unset = true; else credit += +w;
    items.push({ kind: 'duty', label: d.title, w, rec: d });
  }
  return { sup, duties, credit: Math.round(credit * 100) / 100, unset, items };
}

export function loadOf(S, fid, termId) {
  const secs = sectionsOf(S, fid, termId);
  const count = secs.length;
  const limit = limitFor(S, fid, termId);
  const d = dutiesFor(S, fid, termId);
  const total = Math.round((count + d.credit) * 100) / 100;
  const threshold = S.settings.workload_threshold;
  const credits = secs.reduce((a, s) => a + (courseOf(S, s).credits || 0), 0);
  const f = S.ix.fac.get(fid);
  const leave = fullLeaveIn(S, fid, termId);
  const released = releasedIn(S, fid, termId);
  return {
    secs, count, limit, over: count > limit, ug: secs.filter(s => levelOf(S, s) === 'UG').length,
    pg: secs.filter(s => levelOf(S, s) === 'PG').length, duty: d, total, threshold,
    high: threshold != null && threshold !== '' && count <= limit && total > +threshold,
    credits, maxCredits: f ? f.max_credits : null, overCredits: f && f.max_credits ? credits > f.max_credits : false,
    leave, released, onLeave: !!leave,
  };
}

const toMin = t => { if (!t) return null; const [h, m] = t.slice(0, 5).split(':').map(Number); return h * 60 + m; };
export function timeClash(a, b) {
  if (!a.day || !b.day || a.day !== b.day) return false;
  const a1 = toMin(a.start_time), a2 = toMin(a.end_time), b1 = toMin(b.start_time), b2 = toMin(b.end_time);
  return a1 != null && b1 != null && a1 < b2 && b1 < a2;
}

// Checks run on every save. Returns { block, overLimit, warnings[] }.
export function checkSection(S, s) {
  const out = { block: null, overLimit: null, warnings: [] };
  const term = S.ix.term.get(s.term_id);
  const course = S.ix.course.get(s.course_id) || {};
  const live = sec => sec.id !== s.id && sec.status !== 'withdrawn' && sec.term_id === s.term_id;
  if (s.faculty_id && s.status !== 'withdrawn') {
    const lv = fullLeaveIn(S, s.faculty_id, term);
    if (lv) out.block = `${facName(S, s.faculty_id)} is on approved leave from ${fmtDate(lv.start_date)} to ${fmtDate(lv.end_date)}. This is a hard block and cannot be overridden.`;
    const others = sectionsOf(S, s.faculty_id, s.term_id).filter(x => x.id !== s.id);
    const count = others.length + 1, limit = limitFor(S, s.faculty_id, s.term_id);
    if (count > limit && !s.override_approved) out.overLimit = { count, limit, released: releasedIn(S, s.faculty_id, s.term_id) };
    const d = dutiesFor(S, s.faculty_id, s.term_id);
    const thr = S.settings.workload_threshold;
    if (thr != null && thr !== '' && count <= limit && count + d.credit > +thr)
      out.warnings.push({ code: 'high_workload', msg: `High total workload: ${count} courses + ${d.credit} duty credit = ${count + d.credit} (threshold ${thr}).` });
    const f = S.ix.fac.get(s.faculty_id);
    const credits = others.reduce((a, x) => a + (courseOf(S, x).credits || 0), 0) + (course.credits || 0);
    if (f && f.max_credits && credits > f.max_credits)
      out.warnings.push({ code: 'max_load', msg: `Over maximum load: ${credits} credits across UG + PG (maximum ${f.max_credits}).` });
    for (const o of others) if (timeClash(o, s))
      out.warnings.push({ code: 'time_clash', msg: `Time clash: ${facName(S, s.faculty_id)} also teaches ${courseOf(S, o).code} ${o.section_no} on ${o.day} ${o.start_time}-${o.end_time}.` });
    if (f && f.type === 'adjunct') {
      const c = (S.contracts || []).find(c => c.faculty_id === f.id && c.term_id === s.term_id && (c.section_ids || []).includes(s.id));
      if (!c || c.status !== 'signed')
        out.warnings.push({ code: 'contract_unsigned', msg: `Adjunct contract is ${c ? c.status : 'not yet created'}: the lecturer cannot teach before it is signed.` });
    }
  }
  if (s.room_id) {
    const room = S.ix.room.get(s.room_id);
    for (const o of S.sections) if (live(o) && o.room_id === s.room_id && timeClash(o, s))
      out.warnings.push({ code: 'room_double', msg: `Room double-booked: ${room.name} is also used by ${courseOf(S, o).code} ${o.section_no} at that time.` });
    const need = Math.max(s.cap || 0, s.expected_enrolment || 0);
    if (room && need > room.capacity)
      out.warnings.push({ code: 'room_capacity', msg: `Room under capacity: ${room.name} seats ${room.capacity}, section needs ${need}.` });
  }
  return out;
}

// Flags for display on boards (do not block)
export function sectionFlags(S, s, opts = {}) {
  const f = [];
  const term = S.ix.term.get(s.term_id);
  if (!term) return f;
  if (s.status === 'withdrawn') return f;
  if (s.needs_reassignment) f.push({ code: 'reassign', tone: 'red', label: 'Needs reassignment' });
  if (!s.faculty_id) {
    const d = daysBetween(today(), term.start_date);
    if (d <= S.settings.unstaffed_warning_days && d >= -14) f.push({ code: 'unstaffed', tone: 'red', label: `Unstaffed, ${d >= 0 ? d + ' days to start' : 'term started'}` });
    else f.push({ code: 'unstaffed_later', tone: 'grey', label: 'Unstaffed' });
  }
  if (s.status === 'pending_override') f.push({ code: 'override', tone: 'red', label: 'Awaiting Director override' });
  if (s.status === 'queried') f.push({ code: 'queried', tone: 'amber', label: 'Queried by faculty' });
  if (s.faculty_id && !opts.coordinator) {
    const L = loadOf(S, s.faculty_id, s.term_id);
    if (L.over) f.push({ code: 'over', tone: 'red', label: `Over course limit (${L.count}/${L.limit})` });
    if (L.high) f.push({ code: 'high', tone: 'amber', label: 'High total workload' });
    if (L.onLeave && !s.needs_reassignment) f.push({ code: 'leave', tone: 'grey', label: 'Lecturer unavailable' });
    for (const w of checkSection(S, s).warnings.filter(w => ['time_clash', 'room_double', 'room_capacity', 'contract_unsigned'].includes(w.code)))
      f.push({ code: w.code, tone: 'amber', label: { time_clash: 'Time clash', room_double: 'Room double-booked', room_capacity: 'Room too small', contract_unsigned: 'Contract not signed' }[w.code], title: w.msg });
  }
  if (s.actual_enrolment != null && s.cap) {
    if (s.actual_enrolment > s.cap) f.push({ code: 'enrol_over', tone: 'amber', label: `Enrolment over cap (${s.actual_enrolment}/${s.cap})` });
    else if (s.actual_enrolment < s.cap * S.settings.low_enrolment_ratio) f.push({ code: 'enrol_low', tone: 'amber', label: `Low enrolment (${s.actual_enrolment}/${s.cap})` });
  }
  return f;
}

export function fmtDate(iso) {
  if (!iso) return '';
  const d = new Date(iso.length === 10 ? iso + 'T12:00:00' : iso);
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}
export function fmtDateTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + ' ' + d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}
export const termLabel = (S, id) => { const t = S.ix.term.get(id); if (!t) return id; return `${t.name} ${S.ix.year.get(t.academic_year_id).label}`; };
export const isActiveTerm = (S, id) => { const t = S.ix.term.get(id); return t && t.end_date >= today(); };
export function currentAY(S) {
  const td = today();
  return S.academic_years.find(y => y.start_date <= td && y.end_date >= td) || S.academic_years[S.academic_years.length - 1];
}
export function nextAY(S) {
  const cur = currentAY(S);
  return S.academic_years.filter(y => y.start_date > cur.start_date).sort((a, b) => a.start_date.localeCompare(b.start_date))[0] || null;
}
