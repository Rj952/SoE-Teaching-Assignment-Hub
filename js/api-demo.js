// Demo backend: the whole database lives in this browser (localStorage).
// It mirrors the Postgres triggers and RPCs so the demo behaves like the real system.
import { scopeFor, rolesOf } from './policy.js';
import { index, checkSection, SENDABLE, today, workingDaysSince, loadOf, dutiesFor, fullLeaveIn, overlaps, levelOf } from './rules.js';

const KEY = 'soe-hub-demo-v3';
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Math.random().toString(36).slice(2) + Date.now());
const now = () => new Date().toISOString().slice(0, 19);

export class DemoBackend {
  mode = 'demo';
  async init() {
    const raw = localStorage.getItem(KEY);
    if (raw) { this.db = JSON.parse(raw); return; }
    const r = await fetch('data/seed.json', { cache: 'no-cache' });
    this.db = await r.json();
    this.persist();
  }
  persist() {
    try { localStorage.setItem(KEY, JSON.stringify(this.db)); } catch (e) { console.warn('Could not save demo data', e); }
  }
  reset() { localStorage.removeItem(KEY); }
  people() {
    return this.db.users.map(u => ({ ...u, roles: rolesOf(this.db, u.id) }));
  }
  async signIn(userId) { this.uid = userId; sessionStorage.setItem('soe-hub-uid', userId); this.reminders(); }
  async resume() { const id = sessionStorage.getItem('soe-hub-uid'); if (id && this.db.users.some(u => u.id === id)) { this.uid = id; return true; } return false; }
  async signOut() { this.uid = null; sessionStorage.removeItem('soe-hub-uid'); }
  async load() {
    const S = index(scopeFor(this.db, this.uid));
    S.me = this.db.users.find(u => u.id === this.uid);
    S.roles = rolesOf(this.db, this.uid);
    return S;
  }
  full() { return index(scopeFor(this.db, null, { all: true })); }

  // ---------------------------------------------------------------- helpers
  roles() { return rolesOf(this.db, this.uid); }
  has(r) { return this.roles().includes(r); }
  must(cond, msg = 'You do not have permission to do that.') { if (!cond) { const e = new Error(msg); e.code = 'FORBIDDEN'; throw e; } }
  audit(action, table, id, oldv, newv) {
    this.db.audit.push({ id: uuid(), at: now(), user_id: this.uid, action, table_name: table, record_id: id, old_value: oldv ?? null, new_value: newv ?? null });
  }
  notify(userId, type, message, table, id) {
    if (!userId) return;
    this.db.notifications.push({ id: uuid(), recipient_user_id: userId, type, message, related_table: table, related_id: id, created_at: now(), read: false });
  }
  notifyRole(role, type, message, table, id) {
    for (const r of this.db.user_roles.filter(r => r.role === role)) this.notify(r.user_id, type, message, table, id);
  }
  userOfFaculty(fid) { return this.db.users.find(u => u.faculty_id === fid)?.id; }
  label(s) {
    const c = this.db.courses.find(c => c.id === s.course_id); const t = this.db.terms.find(t => t.id === s.term_id);
    const y = this.db.academic_years.find(y => y.id === t.academic_year_id);
    return `${c.code} Section ${s.section_no} (${t.name} ${y.label})`;
  }
  levelOfSec(s) { return this.db.courses.find(c => c.id === s.course_id).level; }
  canEditLevel(level) { return (level === 'UG' && this.has('ug_scheduler')) || (level === 'PG' && this.has('pg_scheduler')); }
  coordinates(courseId) {
    const c = this.db.courses.find(c => c.id === courseId);
    return this.db.programme_coordinators.some(p => p.user_id === this.uid && p.programme_id === c.programme_id);
  }
  coordinatorsOf(courseId) {
    const c = this.db.courses.find(c => c.id === courseId);
    return this.db.programme_coordinators.filter(p => p.programme_id === c.programme_id).map(p => p.user_id);
  }
  schedulerRole(s) { return this.levelOfSec(s) === 'UG' ? 'ug_scheduler' : 'pg_scheduler'; }

  // Equivalent of the sections_rules + sections_notify triggers.
  writeSection(row, old, before = null) {
    const changed = !old || row.faculty_id !== old.faculty_id || row.term_id !== old.term_id || row.status !== old.status;
    if (row.faculty_id && changed && row.status !== 'withdrawn') {
      const F = this.full();
      const chk = checkSection(F, row);
      if (chk.block && (!old || row.faculty_id !== old.faculty_id || row.term_id !== old.term_id)) {
        const e = new Error(chk.block); e.code = 'LEAVE_BLOCK'; throw e;
      }
      if (chk.overLimit) {
        if (SENDABLE.includes(row.status)) {
          const e = new Error(`Over the course limit (${chk.overLimit.count} of ${chk.overLimit.limit}). The Director must approve an override before this can go to faculty.`);
          e.code = 'OVER_LIMIT'; throw e;
        }
        if (!['pending_override', 'requested'].includes(row.status)) row.status = 'pending_override';
      }
    }
    if (old) Object.assign(old, row); else this.db.sections.push(row);
    const s = old || row;
    this.audit(old ? 'update' : 'insert', 'sections', s.id, before, { ...s });
    if (s.faculty_id && (!old || this._prevFac !== s.faculty_id))
      this.notify(this.userOfFaculty(s.faculty_id), 'assigned', `You have been assigned ${this.label(s)}${s.status === 'pending_override' ? ', pending Director approval' : ''}.`, 'sections', s.id);
    return s;
  }

  // ---------------------------------------------------------------- sections
  async saveSection(input, { ack = [] } = {}) {
    const old = input.id ? this.db.sections.find(s => s.id === input.id) : null;
    const level = this.db.courses.find(c => c.id === input.course_id).level;
    const isSched = this.canEditLevel(level);
    if (!isSched) {
      this.must(this.coordinates(input.course_id), 'Only the coordinator of this programme or the ' + level + ' scheduler can change this section.');
      this.must(!old || old.status === 'requested', 'This request has been drafted by the Scheduler. Use "Request change" instead.');
      this.must(['requested', 'withdrawn'].includes(input.status) && !input.faculty_id, 'Coordinators can only submit or withdraw requests.');
    }
    const before = old ? { ...old } : null;
    this._prevFac = old ? old.faculty_id : null;
    const row = { ...(old || {}), ...input };
    if (!old) {
      Object.assign(row, {
        id: uuid(), submitted_by: row.submitted_by || this.uid, submitted_at: row.submitted_at || now(),
        needs_reassignment: false, override_approved: false, override_id: null, acknowledged_warnings: [], notes: row.notes || '',
        actual_enrolment: row.actual_enrolment ?? null,
      });
    }
    if (old && before.faculty_id !== row.faculty_id) { row.needs_reassignment = false; if (before.override_approved) row.override_approved = false; }
    if (ack.length) {
      row.acknowledged_warnings = [...(row.acknowledged_warnings || []), ...ack.map(w => ({ code: w.code, msg: w.msg, by: this.uid, at: now() }))];
    }
    const s = this.writeSection(row, old, before);
    for (const w of ack) this.audit('acknowledge_warning', 'sections', s.id, null, { warning: w.code, message: w.msg });
    if (before) {
      if (before.status !== s.status || before.faculty_id !== s.faculty_id)
        for (const u of this.coordinatorsOf(s.course_id))
          this.notify(u, s.faculty_id && !before.faculty_id ? 'staffed' : 'status_change',
            `${this.label(s)}: ${s.faculty_id && !before.faculty_id ? 'now staffed' : s.status.replace('_', ' ')}.`, 'sections', s.id);
    } else if (!isSched) {
      this.notifyRole(level === 'UG' ? 'ug_scheduler' : 'pg_scheduler', 'new_request', `New teaching request: ${this.label(s)}.`, 'sections', s.id);
    }
    this.persist();
    return s;
  }

  async requestOverride(sectionId, reason, roleType) {
    const s = this.db.sections.find(x => x.id === sectionId);
    this.must(this.canEditLevel(this.levelOfSec(s)), 'Only the ' + this.levelOfSec(s) + ' scheduler can request this override.');
    this.must(reason && reason.trim(), 'A reason is required.');
    const F = this.full(); const L = loadOf(F, s.faculty_id, s.term_id);
    const o = {
      id: uuid(), faculty_id: s.faculty_id, section_ids: [s.id], term_id: s.term_id, course_count: L.count, course_limit: L.limit,
      total_workload: L.total, reason: reason.trim(), role_type: roleType, requested_by: this.uid, requested_at: now(),
      status: 'pending', director_comment: null, decided_by: null, decided_at: null,
    };
    this.db.overrides.push(o);
    const before = { ...s };
    s.status = 'pending_override'; s.override_id = o.id;
    this.audit('insert', 'overrides', o.id, null, o);
    this.audit('update', 'sections', s.id, before, { ...s });
    this.notifyRole('director', 'override_request', `New override request: ${this.label(s)} for ${F.ix.fac.get(s.faculty_id).full_name} (${L.count} courses, limit ${L.limit}).`, 'overrides', o.id);
    for (const u of this.coordinatorsOf(s.course_id)) this.notify(u, 'status_change', `${this.label(s)} is awaiting a Director override.`, 'sections', s.id);
    this.persist();
    return o;
  }

  async decideOverride(id, decision, comment) {
    this.must(this.has('director'), 'Only the Director can decide override requests.');
    const o = this.db.overrides.find(x => x.id === id);
    const before = { ...o };
    Object.assign(o, { status: decision, director_comment: comment || null, decided_by: this.uid, decided_at: now() });
    this.audit('override_decision', 'overrides', o.id, before, { ...o });
    for (const sid of o.section_ids) {
      const s = this.db.sections.find(x => x.id === sid); if (!s) continue;
      const sb = { ...s };
      if (decision === 'approved') { s.override_approved = true; s.status = 'drafted'; }
      if (decision === 'declined') {
        s.faculty_id = null; s.status = 'drafted'; s.override_approved = false;
        for (const u of this.coordinatorsOf(s.course_id)) this.notify(u, 'override_declined', `${this.label(s)} needs a new lecturer: the override was declined.`, 'sections', s.id);
      }
      if (decision !== 'more_info') this.audit('update', 'sections', s.id, sb, { ...s });
      this.notify(o.requested_by, 'override_decision', `Director ${decision === 'more_info' ? 'asked for more information on' : decision} the override for ${this.label(s)}${comment ? ': "' + comment + '"' : '.'}`, 'overrides', o.id);
    }
    this.persist();
  }

  // Scheduler replies to "more info" by updating the reason; goes back to pending.
  async updateOverrideReason(id, reason) {
    const o = this.db.overrides.find(x => x.id === id);
    const s = this.db.sections.find(x => x.id === o.section_ids[0]);
    this.must(this.canEditLevel(this.levelOfSec(s)));
    const before = { ...o };
    o.reason = reason; o.status = 'pending'; o.requested_at = now();
    this.audit('update', 'overrides', o.id, before, { ...o });
    this.notifyRole('director', 'override_request', `More information added to the override request for ${this.label(s)}.`, 'overrides', o.id);
    this.persist();
  }

  async facultyRespond(sectionId, action, message) {
    const me = this.db.users.find(u => u.id === this.uid);
    const s = this.db.sections.find(x => x.id === sectionId);
    this.must(s && s.faculty_id === me.faculty_id, 'Not your assignment.');
    const before = { ...s };
    if (action === 'acknowledge') { if (['sent', 'queried'].includes(s.status)) s.status = 'acknowledged'; }
    else {
      if (['sent', 'acknowledged'].includes(s.status)) s.status = 'queried';
      const q = { id: uuid(), faculty_id: me.faculty_id, target_table: 'sections', target_id: s.id, body: message || '', status: 'open', at: now(), response: null };
      this.db.queries.push(q);
      this.notifyRole(this.schedulerRole(s), 'query', `${me.full_name} queried ${this.label(s)}: "${message}"`, 'sections', s.id);
      for (const u of this.coordinatorsOf(s.course_id)) this.notify(u, 'query', `${this.label(s)} was queried by the lecturer.`, 'sections', s.id);
    }
    this.audit(action === 'acknowledge' ? 'acknowledge' : 'query', 'sections', s.id, before, { ...s });
    for (const u of this.coordinatorsOf(s.course_id)) if (action === 'acknowledge') this.notify(u, 'status_change', `${this.label(s)}: acknowledged by faculty.`, 'sections', s.id);
    this.persist();
  }

  async addQuery(table, id, body) {
    const me = this.db.users.find(u => u.id === this.uid);
    this.must(me.faculty_id, 'Only faculty can query their records.');
    const q = { id: uuid(), faculty_id: me.faculty_id, target_table: table, target_id: id, body, status: 'open', at: now(), response: null };
    this.db.queries.push(q);
    this.notifyRole('contracts_officer', 'query', `${me.full_name} queried a ${table === 'leave' ? 'leave' : 'duty'} record: "${body}"`, 'queries', q.id);
    this.audit('insert', 'queries', q.id, null, q);
    this.persist();
  }
  async answerQuery(id, response) {
    this.must(this.has('ug_scheduler') || this.has('pg_scheduler') || this.has('director') || this.has('contracts_officer'));
    const q = this.db.queries.find(x => x.id === id);
    const before = { ...q };
    q.response = response; q.status = 'answered';
    this.audit('update', 'queries', q.id, before, { ...q });
    this.notify(this.userOfFaculty(q.faculty_id), 'query_answer', `Your query was answered: "${response}"`, 'queries', q.id);
    this.persist();
  }

  // ---------------------------------------------------------------- leave / duties / supervision / contracts
  canAdmin() { return this.has('contracts_officer') || this.has('director'); }
  async saveLeave(rec, priv) {
    this.must(this.canAdmin(), 'Only the Contracts/Admin officer or Director can enter leave.');
    let l = rec.id ? this.db.leave.find(x => x.id === rec.id) : null;
    const before = l ? { ...l } : null;
    if (!l) { l = { id: uuid(), status: this.has('director') ? 'approved' : 'pending', entered_by: this.uid, entered_at: now(), approved_by: null, approval_date: null }; this.db.leave.push(l); }
    Object.assign(l, rec, { id: l.id });
    if (l.status === 'approved' && !l.approved_by) { l.approved_by = this.uid; l.approval_date = today(); }
    let p = this.db.leave_private.find(x => x.leave_id === l.id);
    if (!p) { p = { leave_id: l.id }; this.db.leave_private.push(p); }
    Object.assign(p, priv);
    this.audit(before ? 'update' : 'insert', 'leave', l.id, before, { ...l });
    this.afterLeave(l, before);
    this.persist();
    return l;
  }
  async approveLeave(id) {
    this.must(this.has('director'), 'Only the Director approves leave.');
    const l = this.db.leave.find(x => x.id === id); const before = { ...l };
    Object.assign(l, { status: 'approved', approved_by: this.uid, approval_date: today() });
    this.audit('approve', 'leave', l.id, before, { ...l });
    this.afterLeave(l, before);
    this.persist();
  }
  afterLeave(l, before) {
    const fu = this.userOfFaculty(l.faculty_id);
    this.notify(fu, before ? 'leave_changed' : 'leave_added', `A leave or release record on your profile was ${before ? 'changed' : 'added'}.`, 'leave', l.id);
    if (l.status !== 'approved' || !l.is_full) return;
    if (before && before.status === 'approved' && before.start_date === l.start_date && before.end_date === l.end_date && before.is_full) return;
    for (const s of this.db.sections) {
      if (s.faculty_id !== l.faculty_id || s.status === 'withdrawn') continue;
      const t = this.db.terms.find(t => t.id === s.term_id);
      if (!overlaps(t.start_date, t.end_date, l.start_date, l.end_date) || s.needs_reassignment) continue;
      const sb = { ...s };
      s.needs_reassignment = true;
      this.audit('update', 'sections', s.id, sb, { ...s });
      this.notifyRole(this.schedulerRole(s), 'needs_reassignment', `${this.label(s)} needs reassignment: lecturer unavailable (leave).`, 'sections', s.id);
      for (const u of this.coordinatorsOf(s.course_id)) this.notify(u, 'needs_reassignment', `${this.label(s)} needs a new lecturer.`, 'sections', s.id);
    }
  }
  async saveDuty(rec) {
    this.must(this.canAdmin(), 'Only the Contracts/Admin officer or Director can enter duties.');
    let d = rec.id ? this.db.duties.find(x => x.id === rec.id) : null; const before = d ? { ...d } : null;
    if (!d) { d = { id: uuid(), status: this.has('director') ? 'approved' : 'pending', approved_by: this.has('director') ? this.uid : null }; this.db.duties.push(d); }
    Object.assign(d, rec, { id: d.id });
    this.audit(before ? 'update' : 'insert', 'duties', d.id, before, { ...d });
    this.notify(this.userOfFaculty(d.faculty_id), before ? 'duty_changed' : 'duty_added', `A duty record on your profile was ${before ? 'changed' : 'added'}: ${d.title}.`, 'duties', d.id);
    this.persist();
  }
  async approveDuty(id) {
    this.must(this.has('director'), 'Only the Director approves duty records.');
    const d = this.db.duties.find(x => x.id === id); const before = { ...d };
    d.status = 'approved'; d.approved_by = this.uid;
    this.audit('approve', 'duties', d.id, before, { ...d });
    this.persist();
  }
  async saveSupervision(rec) {
    this.must(this.canAdmin(), 'Only the Contracts/Admin officer or Director can enter supervision.');
    let d = rec.id ? this.db.supervision.find(x => x.id === rec.id) : null; const before = d ? { ...d } : null;
    if (!d) { d = { id: uuid() }; this.db.supervision.push(d); }
    Object.assign(d, rec, { id: d.id });
    this.audit(before ? 'update' : 'insert', 'supervision', d.id, before, { ...d });
    this.notify(this.userOfFaculty(d.faculty_id), before ? 'duty_changed' : 'duty_added', `A supervision record on your profile was ${before ? 'changed' : 'added'}.`, 'supervision', d.id);
    this.persist();
  }
  async saveContract(rec) {
    this.must(this.has('contracts_officer'), 'Only the Contracts/Admin officer manages contracts.');
    let c = rec.id ? this.db.contracts.find(x => x.id === rec.id) : null; const before = c ? { ...c } : null;
    if (!c) { c = { id: uuid(), documents: [], currency: 'JMD' }; this.db.contracts.push(c); }
    Object.assign(c, rec, { id: c.id, updated_at: now() });
    this.audit(before ? 'update' : 'insert', 'contracts', c.id, before, { ...c });
    if (before && before.status !== c.status) {
      const f = this.db.faculty.find(f => f.id === c.faculty_id);
      for (const r of ['ug_scheduler', 'pg_scheduler']) this.notifyRole(r, 'contract', `Contract for ${f.full_name} is now ${c.status}.`, 'contracts', c.id);
      this.notify(this.userOfFaculty(c.faculty_id), 'contract', `Your contract is now ${c.status}.`, 'contracts', c.id);
    }
    this.persist();
  }

  // ---------------------------------------------------------------- settings
  async saveSettings(patch) {
    this.must(this.has('director'), 'Only the Director can change settings.');
    const before = { ...this.db.settings };
    Object.assign(this.db.settings, patch, { updated_by: this.uid, updated_at: now() });
    this.audit('update', 'settings', null, before, { ...this.db.settings });
    this.persist();
  }
  async saveWeighting(dtype, value, ay) {
    this.must(this.has('director'), 'Only the Director sets workload weightings.');
    let w = this.db.duty_weightings.find(x => x.duty_type === dtype && x.effective_academic_year === ay);
    const before = w ? { ...w } : null;
    if (!w) { w = { id: uuid(), duty_type: dtype, effective_academic_year: ay }; this.db.duty_weightings.push(w); }
    Object.assign(w, { value: value === '' || value == null ? null : +value, set_by: this.uid, set_at: now() });
    this.audit(before ? 'update' : 'insert', 'duty_weightings', w.id, before, { ...w });
    this.persist();
  }

  // ---------------------------------------------------------------- conversation, notifications, import
  async addComment(sectionId, kind, body) {
    const s = this.db.sections.find(x => x.id === sectionId);
    const overview = this.has('ug_scheduler') || this.has('pg_scheduler') || this.has('director');
    this.must(overview || this.coordinates(s.course_id));
    const c = { id: uuid(), section_id: sectionId, author_user_id: this.uid, kind, body, at: now(), status: kind === 'change_request' ? 'open' : null };
    this.db.comments.push(c);
    if (overview) for (const u of this.coordinatorsOf(s.course_id)) this.notify(u, 'comment', `Scheduler replied on ${this.label(s)}.`, 'sections', s.id);
    else this.notifyRole(this.schedulerRole(s), kind === 'change_request' ? 'change_request' : 'comment', `${kind === 'change_request' ? 'Change requested' : 'Comment'} on ${this.label(s)}: "${body}"`, 'sections', s.id);
    this.persist();
  }
  async markRead(ids) {
    for (const n of this.db.notifications) if (n.recipient_user_id === this.uid && (!ids || ids.includes(n.id))) n.read = true;
    this.persist();
  }
  async importEnrolment(rows) {
    this.must(this.has('ug_scheduler') || this.has('pg_scheduler'), 'Only schedulers import enrolment.');
    const report = { updated: 0, skipped: [] };
    for (const r of rows) {
      const c = this.db.courses.find(c => c.code.toUpperCase() === String(r.course_code || '').trim().toUpperCase());
      const s = c && this.db.sections.find(s => s.course_id === c.id && s.term_id === String(r.term_id).trim() && s.section_no === String(r.section_no || 'A').trim());
      const n = parseInt(r.actual_enrolment, 10);
      if (!s || Number.isNaN(n) || !this.canEditLevel(c.level)) { report.skipped.push(r); continue; }
      const before = { ...s }; s.actual_enrolment = n;
      this.audit('import_enrolment', 'sections', s.id, before, { ...s });
      report.updated++;
    }
    this.persist();
    return report;
  }

  // Daily reminders (pg_cron in Supabase): pending overrides > N working days -> Director.
  reminders() {
    if (!this.has('director')) return;
    const d = today();
    for (const o of this.db.overrides.filter(o => o.status === 'pending')) {
      if (workingDaysSince(o.requested_at) <= this.db.settings.override_reminder_working_days) continue;
      const key = 'rem-' + o.id + '-' + d;
      if (this.db.notifications.some(n => n.related_id === o.id && n.type === 'override_reminder' && n.created_at.slice(0, 10) === d)) continue;
      const s = this.db.sections.find(x => x.id === o.section_ids[0]);
      this.notify(this.uid, 'override_reminder', `Reminder: override request pending ${workingDaysSince(o.requested_at)} working days: ${this.label(s)}.`, 'overrides', o.id);
      void key;
    }
    this.persist();
  }
}
