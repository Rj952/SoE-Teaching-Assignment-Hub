// Supabase backend: same interface as api-demo.js, but every read and write goes through Postgres,
// where row-level security, triggers and RPCs enforce the rules. Used only when js/config.js has keys.
import { index, today } from './rules.js';

const TABLES = ['settings', 'academic_years', 'terms', 'programmes', 'rooms', 'courses', 'duty_types', 'duty_weightings',
  'faculty', 'user_roles', 'programme_coordinators', 'sections', 'overrides', 'leave', 'leave_private', 'duties',
  'supervision', 'contracts', 'comments', 'queries', 'notifications', 'audit', 'coordination_notes', 'direct_messages'];

export class SupabaseBackend {
  mode = 'supabase';
  constructor(cfg) { this.cfg = cfg; }
  async init() {
    const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
    this.sb = createClient(this.cfg.supabaseUrl, this.cfg.supabaseAnonKey);
  }
  async resume() { const { data } = await this.sb.auth.getSession(); return !!data.session; }
  async signOut() { await this.sb.auth.signOut(); }
  reset() {}
  signInHtml() {
    return `<main id="main" class="signin"><div class="signin-hero"><p class="eyebrow">School of Education</p>
      <h1 class="display">Teaching<br><span class="hl">Assignment</span> Hub</h1>
      <p class="lede">Sign in with your staff email. We'll send you a one-time sign-in link.</p></div>
      <form class="panel" id="otp"><h2>Sign in</h2><label class="field"><span class="field-label">Staff email</span><input type="email" name="email" required autocomplete="email"></label>
      <button class="btn btn-primary">Email me a sign-in link</button><p class="small muted" id="otp-msg" role="status"></p></form></main>
      <footer class="site-foot"><span>SoE Teaching Assignment Hub</span><span class="credit">Created by Dr. Rohan Jowallah</span></footer>`;
  }
  bindSignIn(root, done) {
    root.querySelector('#otp').addEventListener('submit', async e => {
      e.preventDefault();
      const email = e.target.email.value.trim();
      const { error } = await this.sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + location.pathname, shouldCreateUser: true } });
      root.querySelector('#otp-msg').textContent = error ? 'Could not send the link: ' + error.message : `Check ${email} for your sign-in link.`;
    });
    this.sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_IN') done(); });
  }
  async rpc(name, args) { const { data, error } = await this.sb.rpc(name, args); if (error) throw new Error(clean(error.message)); return data; }
  async q(p) { const { data, error } = await p; if (error) throw new Error(clean(error.message)); return data; }

  async load() {
    const S = {};
    const res = await Promise.all(TABLES.map(t => this.sb.from(t).select('*').limit(10000)));
    TABLES.forEach((t, i) => { if (res[i].error) throw new Error(`${t}: ${res[i].error.message}`); S[t] = res[i].data; });
    S.settings = S.settings[0];
    const uid = (await this.sb.auth.getUser()).data.user.id;
    S.users = await this.q(this.sb.from('app_users').select('*'));
    S.me = S.users.find(u => u.auth_user_id === uid);
    if (!S.me) throw new Error('Your email is not registered in the Hub yet. Ask the System Administrator to add you.')
    if (S.me.active === false) throw new Error('Your Hub account has been deactivated. Contact the System Administrator.');
    S.roles = S.user_roles.filter(r => r.user_id === S.me.id).map(r => r.role);
    for (const k of ['start_time', 'end_time']) for (const s of S.sections) if (s[k]) s[k] = s[k].slice(0, 5);
    if (S.roles.includes('coordinator')) {
      S.coordLinks = S.programme_coordinators;
      S.staffRoles = S.user_roles.filter(r => ['director', 'ug_scheduler', 'pg_scheduler'].includes(r.role));
      S.facultyNames = await this.rpc('my_programme_faculty_names');
      S.unavailable = {}; S.limits = {};
      const active = S.terms.filter(t => t.end_date >= today());
      for (const t of active) {
        const av = await this.rpc('faculty_availability', { p_term: t.id });
        S.unavailable[t.id] = new Set(av.filter(x => !x.available).map(x => x.id));
        S.limits[t.id] = new Map(av.map(x => [x.id, x.course_limit]));
        for (const x of av) if (!S.facultyNames.some(f => f.id === x.id)) S.facultyNames.push({ id: x.id, full_name: x.full_name, expertise: x.expertise });
      }
      S.contractStages = await this.rpc('my_programme_contract_stages');
    }
    return index(S);
  }

  // ---- writes (RLS + triggers decide what is allowed)
  async saveSection(row, { ack = [] } = {}) {
    const me = (await this.sb.auth.getUser()).data.user.id;
    const meRow = (await this.q(this.sb.from('app_users').select('id').eq('auth_user_id', me)))[0];
    const r = { ...row };
    if (ack.length) {
      const cur = r.id ? (await this.q(this.sb.from('sections').select('acknowledged_warnings').eq('id', r.id)))[0]?.acknowledged_warnings || [] : [];
      r.acknowledged_warnings = [...cur, ...ack.map(w => ({ code: w.code, msg: w.msg, by: meRow.id, at: new Date().toISOString() }))];
    }
    if (!r.id) r.submitted_by = meRow.id;
    const data = r.id ? await this.q(this.sb.from('sections').update(r).eq('id', r.id).select()) : await this.q(this.sb.from('sections').insert(r).select());
    if (!data.length) throw new Error('Not saved: you do not have permission to change this section.');
    return data[0];
  }
  requestOverride(id, reason, type) { return this.rpc('request_override', { p_section: id, p_reason: reason, p_role_type: type }); }
  decideOverride(id, d, c) { return this.rpc('decide_override', { p_override: id, p_decision: d, p_comment: c }); }
  updateOverrideReason(id, reason) { return this.rpc('override_add_info', { p_override: id, p_reason: reason }); }
  sendDirectMessage(to, body, about = {}) { return this.rpc('send_direct_message', { p_to: to, p_body: body, p_faculty: about.faculty_id || null, p_term: about.term_id || null }); }
  markMessagesRead(from) { return this.rpc('mark_messages_read', { p_from: from }); }
  addCoordinationNote(fid, term, body) { return this.rpc('add_coordination_note', { p_faculty: fid, p_term: term, p_body: body }); }
  facultyRespond(id, action, msg) { return this.rpc('faculty_respond', { p_section: id, p_action: action, p_message: msg || null }); }
  async addQuery(table, id, body) { const me = await this.meRow(); await this.q(this.sb.from('queries').insert({ faculty_id: me.faculty_id, target_table: table, target_id: id, body })); }
  async answerQuery(id, response) { await this.q(this.sb.from('queries').update({ response, status: 'answered' }).eq('id', id)); }
  async saveLeave(rec, priv) {
    const r = rec.id ? await this.q(this.sb.from('leave').update(rec).eq('id', rec.id).select()) : await this.q(this.sb.from('leave').insert(rec).select());
    await this.q(this.sb.from('leave_private').upsert({ leave_id: r[0].id, ...priv }));
    return r[0];
  }
  async approveLeave(id) { const me = await this.meRow(); await this.q(this.sb.from('leave').update({ status: 'approved', approved_by: me.id, approval_date: today() }).eq('id', id)); }
  async saveDuty(rec) { await this.q(rec.id ? this.sb.from('duties').update(rec).eq('id', rec.id) : this.sb.from('duties').insert(rec)); }
  async approveDuty(id) { const me = await this.meRow(); await this.q(this.sb.from('duties').update({ status: 'approved', approved_by: me.id }).eq('id', id)); }
  async saveSupervision(rec) { await this.q(rec.id ? this.sb.from('supervision').update(rec).eq('id', rec.id) : this.sb.from('supervision').insert(rec)); }
  async saveContract(rec) { rec.updated_at = new Date().toISOString(); await this.q(rec.id ? this.sb.from('contracts').update(rec).eq('id', rec.id) : this.sb.from('contracts').insert(rec)); }
  async saveSettings(patch) { const me = await this.meRow(); await this.q(this.sb.from('settings').update({ ...patch, updated_by: me.id, updated_at: new Date().toISOString() }).eq('id', 1)); }
  async saveWeighting(dtype, value, ay) { const me = await this.meRow(); await this.q(this.sb.from('duty_weightings').upsert({ duty_type: dtype, effective_academic_year: ay, value: value === '' ? null : +value, set_by: me.id, set_at: new Date().toISOString() }, { onConflict: 'duty_type,effective_academic_year' })); }
  async addComment(sectionId, kind, body) { const me = await this.meRow(); await this.q(this.sb.from('comments').insert({ section_id: sectionId, author_user_id: me.id, kind, body, status: kind === 'change_request' ? 'open' : null })); }
  async markRead(ids) { const me = await this.meRow(); let q = this.sb.from('notifications').update({ read: true }).eq('recipient_user_id', me.id); if (ids) q = q.in('id', ids); await this.q(q); }
  async importEnrolment(rows) {
    const report = { updated: 0, skipped: [] };
    const courses = await this.q(this.sb.from('courses').select('id,code'));
    for (const r of rows) {
      const c = courses.find(c => c.code.toUpperCase() === String(r.course_code || '').toUpperCase());
      const n = parseInt(r.actual_enrolment, 10);
      if (!c || Number.isNaN(n)) { report.skipped.push(r); continue; }
      const d = await this.q(this.sb.from('sections').update({ actual_enrolment: n }).eq('course_id', c.id).eq('term_id', r.term_id).eq('section_no', r.section_no || 'A').select('id'));
      if (d.length) report.updated++; else report.skipped.push(r);
    }
    return report;
  }
  // People (System Administrator): one RPC so roles, programmes and the teaching profile change together.
  savePerson(p) { return this.rpc('admin_save_person', { p_person: p }); }
  async openAssignments(fid) { return fid ? this.rpc('admin_open_assignments', { p_faculty: fid }) : 0; }
  async meRow() {
    if (this._me) return this._me;
    const uid = (await this.sb.auth.getUser()).data.user.id;
    this._me = (await this.q(this.sb.from('app_users').select('*').eq('auth_user_id', uid)))[0];
    return this._me;
  }
}
const clean = m => String(m).replace(/^.*?(LEAVE_BLOCK|OVER_LIMIT):\s*/, '');
