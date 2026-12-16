// Demo-mode copy of the database row-level security (supabase/migrations/*_rules_and_rls.sql).
// In Supabase mode the database applies these rules itself; this file is not used there.

export function rolesOf(db, userId) {
  return db.user_roles.filter(r => r.user_id === userId).map(r => r.role);
}

export const PEOPLE_TABLES = ['app_users', 'user_roles', 'faculty'];
const ref = ['settings', 'academic_years', 'terms', 'programmes', 'rooms', 'courses', 'duty_types', 'duty_weightings'];

// Build the slice of data one signed-in person is allowed to read.
export function scopeFor(db, userId, opts = {}) {
  if (opts.all) return clone(db, Object.keys(db));
  const me = db.users.find(u => u.id === userId);
  const roles = rolesOf(db, userId);
  const has = r => roles.includes(r);
  const overview = has('ug_scheduler') || has('pg_scheduler') || has('director');
  const admin = has('contracts_officer');
  // System Administrator: manages people and roles only. Sees the directory, never teaching, leave or contract detail.
  const sysadmin = has('system_admin');
  const myFac = me.faculty_id;
  const myProgs = new Set(db.programme_coordinators.filter(p => p.user_id === userId).map(p => p.programme_id));
  const courseProg = new Map(db.courses.map(c => [c.id, c.programme_id]));
  const coordSec = s => myProgs.has(courseProg.get(s.course_id));
  const S = clone(db, ref);

  S.users = (overview || admin || sysadmin) ? db.users.map(x => ({ ...x })) : [{ ...me }];
  S.user_roles = (overview || sysadmin) ? db.user_roles.slice() : db.user_roles.filter(r => r.user_id === userId);
  S.programme_coordinators = (overview || sysadmin) ? db.programme_coordinators.slice() : db.programme_coordinators.filter(p => p.user_id === userId);
  S.faculty = (overview || admin || sysadmin) ? db.faculty.map(x => ({ ...x })) : db.faculty.filter(f => f.id === myFac).map(x => ({ ...x }));
  S.sections = db.sections.filter(s => overview || admin || (myFac && s.faculty_id === myFac) || coordSec(s)).map(x => ({ ...x }));
  S.overrides = overview ? db.overrides.map(x => ({ ...x })) : [];
  S.leave = db.leave.filter(l => overview || admin || l.faculty_id === myFac && !!myFac).map(x => ({ ...x }));
  const leaveMine = new Set(db.leave.filter(l => l.faculty_id === myFac).map(l => l.id));
  S.leave_private = db.leave_private.filter(p => has('director') || admin || leaveMine.has(p.leave_id)).map(x => ({ ...x }));
  S.duties = db.duties.filter(d => overview || admin || d.faculty_id === myFac && !!myFac).map(x => ({ ...x }));
  S.supervision = db.supervision.filter(d => overview || admin || d.faculty_id === myFac && !!myFac).map(x => ({ ...x }));
  S.contracts = db.contracts.filter(c => overview || admin || c.faculty_id === myFac && !!myFac).map(x => ({ ...x }));
  const secIds = new Set(S.sections.filter(s => overview || coordSec(s)).map(s => s.id));
  S.comments = db.comments.filter(c => overview || secIds.has(c.section_id)).map(x => ({ ...x }));
  S.queries = db.queries.filter(q => overview || admin || q.faculty_id === myFac && !!myFac).map(x => ({ ...x }));
  S.notifications = db.notifications.filter(n => n.recipient_user_id === userId).map(x => ({ ...x }));
  S.audit = overview ? db.audit.slice() : sysadmin ? db.audit.filter(a => PEOPLE_TABLES.includes(a.table_name)) : [];

  // Coordinators. They see every section in both levels (the shared UG + PG picture), and the full
  // workload of "their" lecturers: anyone teaching, or suggested for, a section in their programmes.
  // Leave dates/type of release are visible for those lecturers, but never the reason (leave_private).
  if (has('coordinator') && !overview) {
    const mySecs = db.sections.filter(coordSec);
    const theirs = new Set(mySecs.flatMap(s => [s.faculty_id, s.suggested_faculty_id]).filter(Boolean));
    S.myLecturers = theirs;
    S.sections = db.sections.filter(s => (myFac && s.faculty_id === myFac) || coordSec(s) || s.status !== 'withdrawn').map(x => ({ ...x }));
    S.faculty = db.faculty.filter(f => theirs.has(f.id) || f.id === myFac).map(x => ({ ...x }));
    S.leave = db.leave.filter(l => theirs.has(l.faculty_id) || l.faculty_id === myFac).map(x => ({ ...x }));
    S.duties = db.duties.filter(d => theirs.has(d.faculty_id) || d.faculty_id === myFac).map(x => ({ ...x }));
    S.supervision = db.supervision.filter(d => theirs.has(d.faculty_id) || d.faculty_id === myFac).map(x => ({ ...x }));
    const mySecIds = new Set(mySecs.map(s => s.id));
    S.overrides = db.overrides.filter(o => (o.section_ids || []).some(id => mySecIds.has(id)) || o.requested_by === userId).map(x => ({ ...x }));
    // Directory names only, so messages and notes show who wrote them.
    S.users = db.users.map(u => (u.id === userId ? { ...u } : { id: u.id, full_name: u.full_name, faculty_id: u.faculty_id, active: u.active }));
    S.coordLinks = db.programme_coordinators.map(x => ({ ...x }));
    // Who the Director and the schedulers are, so coordinators can message them.
    S.staffRoles = db.user_roles.filter(r => ['director', 'ug_scheduler', 'pg_scheduler'].includes(r.role)).map(x => ({ ...x }));
    S.coordination_notes = (db.coordination_notes || []).filter(n => theirs.has(n.faculty_id) || n.author_user_id === userId).map(x => ({ ...x }));
  }
  if (overview) S.coordination_notes = (db.coordination_notes || []).map(x => ({ ...x }));
  if (!S.coordination_notes) S.coordination_notes = (db.coordination_notes || []).filter(n => n.faculty_id === myFac).map(x => ({ ...x }));
  // Coordinators (RPC faculty_availability / my_programme_faculty_names): names + Available/Unavailable for everyone else.
  if (has('coordinator') && !overview) {
    const terms = db.terms.map(t => t.id);
    S.facultyNames = db.faculty.filter(f => f.active).map(f => ({ id: f.id, full_name: f.full_name, expertise: f.expertise }));
    // RPC my_programme_contract_stages: stage only, never rate/hours/documents.
    S.contractStages = db.contracts.flatMap(c => (c.section_ids || []).map(id => ({ section_id: id, status: c.status })))
      .filter(cs => { const sec = db.sections.find(x => x.id === cs.section_id); return sec && coordSec(sec); });
    S.unavailable = {};
    // Effective course limit per lecturer and term (RPC faculty_availability): the number only, never why.
    S.limits = {};
    for (const t of terms) {
      const term = db.terms.find(x => x.id === t);
      const inTerm = l => l.status === 'approved' && l.start_date <= term.end_date && l.end_date >= term.start_date;
      S.unavailable[t] = new Set(db.leave.filter(l => l.is_full && inTerm(l)).map(l => l.faculty_id));
      S.limits[t] = new Map(db.faculty.filter(f => f.active).map(f => [f.id, Math.max(0, db.settings.course_limit -
        db.leave.filter(l => !l.is_full && l.faculty_id === f.id && inTerm(l)).reduce((a, l) => a + (l.courses_released || 0), 0))]));
    }
  }
  // Direct messages: only the ones I sent or received.
  S.direct_messages = (db.direct_messages || []).filter(m => m.from_user_id === userId || m.to_user_id === userId).map(x => ({ ...x }));
  return S;
}

function clone(db, keys) {
  const o = {};
  for (const k of keys) o[k] = Array.isArray(db[k]) ? db[k].map(x => (typeof x === 'object' ? { ...x } : x)) : { ...db[k] };
  return o;
}
