// Messages: direct conversations between programme coordinators (UG <-> PG), and between the Director and coordinators.
// A message can be tagged with the lecturer and term it is about, so both sides know the context.
import { esc, $, on, toast, opt } from '../ui.js';
import { facName, termLabel, fmtDateTime, loadOf } from '../rules.js';

export const unreadMessages = S => (S.direct_messages || []).filter(m => m.to_user_id === S.me.id && !m.read_at).length;

// People this user can message: other coordinators and the Director (for a coordinator); every coordinator (for the Director).
export function coordinatorsList(S, role) {
  const links = S.coordLinks || S.programme_coordinators || [];
  const active = id => id !== S.me.id && S.ix.user.has(id) && S.ix.user.get(id).active !== false;
  const coords = [...new Set(links.map(l => l.user_id))].filter(active).map(id => {
    const progs = links.filter(l => l.user_id === id).map(l => S.ix.prog.get(l.programme_id)).filter(Boolean);
    return { id, name: S.ix.user.get(id).full_name, progs, levels: [...new Set(progs.map(p => p.level))], director: 0 };
  });
  // Coordinators also see the Director and the UG/PG schedulers; staff see coordinators only.
  const staffRows = S.staffRoles || (S.user_roles || []).filter(r => ['director', 'ug_scheduler', 'pg_scheduler'].includes(r.role));
  const LABEL = { director: 'Director / Head', ug_scheduler: 'UG Scheduler', pg_scheduler: 'PG Scheduler' };
  const isCoord = role === 'coordinator';
  const staffIds = isCoord ? [...new Set(staffRows.map(r => r.user_id))].filter(active) : [];
  const dirs = staffIds.map(id => {
    const rs = staffRows.filter(r => r.user_id === id).map(r => r.role);
    return { id, name: S.ix.user.get(id).full_name, progs: [], levels: [], director: rs.includes('director') ? 2 : 1, staffLabel: rs.map(r => LABEL[r]).join(' + ') };
  }).sort((a, b) => b.director - a.director || a.staffLabel.localeCompare(b.staffLabel));
  return [...dirs, ...coords.sort((a, b) => a.levels.join().localeCompare(b.levels.join()) || a.name.localeCompare(b.name))];
}

export function render(App, el) {
  const S = App.S;
  const st = App.state.msg || (App.state.msg = { with: '', about: '' });
  const people = coordinatorsList(S, App.role);
  const msgs = S.direct_messages || [];
  const convo = id => msgs.filter(m => (m.from_user_id === id && m.to_user_id === S.me.id) || (m.from_user_id === S.me.id && m.to_user_id === id)).sort((a, b) => a.at.localeCompare(b.at));
  const unreadFrom = id => msgs.filter(m => m.from_user_id === id && m.to_user_id === S.me.id && !m.read_at).length;
  const last = id => convo(id).slice(-1)[0];
  // Most recent conversation first; then everyone else.
  people.sort((a, b) => (b.director - a.director) || (last(b.id)?.at || '').localeCompare(last(a.id)?.at || ''));
  if (!st.with || !people.some(p => p.id === st.with)) st.with = (people.find(p => last(p.id)) || people[0])?.id || '';
  const sel = people.find(p => p.id === st.with);
  const thread = sel ? convo(sel.id) : [];
  const facOpts = (S.facultyNames || S.faculty || []).slice().sort((a, b) => a.full_name.localeCompare(b.full_name));

  const isDir = App.role !== 'coordinator';
  const who = p => p.director ? `<span class="chip ${p.director === 2 ? 'chip-key' : 'chip-role'}">${esc(p.staffLabel)}</span>` : p.progs.map(g => `<span class="lvl lvl-${g.level}">${g.level}</span> ${esc(g.code)}`).join(' · ');
  el.innerHTML = `<p class="lede-sm">${isDir ? 'Message any programme coordinator directly, at either level.' : 'Message the Director, the UG and PG Schedulers, or any other programme coordinator directly.'} Tag a lecturer to show what the message is about; their course count this term appears with it. Only the two people in a conversation can read it.</p>
  <div class="msg-layout">
    <nav class="msg-people" aria-label="${isDir ? 'Coordinators' : 'Director, schedulers and coordinators'}">
      <h2 class="h3">${isDir ? 'Coordinators' : 'Director, schedulers and coordinators'}</h2>
      <ul>${people.map(p => { const u = unreadFrom(p.id); const l = last(p.id); return `<li><button class="msg-person ${p.id === st.with ? 'is-on' : ''}" data-with="${p.id}" ${p.id === st.with ? 'aria-current="true"' : ''}>
        <span class="msg-name">${esc(p.name)}${u ? ` <span class="tab-n tab-n-red" aria-label="${u} unread">${u}</span>` : ''}</span>
        <span class="small">${who(p)}</span>
        ${l ? `<span class="small muted msg-preview">${l.from_user_id === S.me.id ? 'You: ' : ''}${esc(l.body.slice(0, 60))}${l.body.length > 60 ? '…' : ''}</span>` : ''}</button></li>`; }).join('')}</ul>
    </nav>
    <section class="msg-thread panel" aria-labelledby="msg-h">
      ${sel ? `<h2 id="msg-h">${esc(sel.name)} <span class="small muted">${sel.director ? esc(sel.staffLabel) : sel.progs.map(g => `${esc(g.code)} (${g.level})`).join(', ')}</span></h2>
      <ol class="bubbles" aria-live="polite">${thread.length ? thread.map(m => bubble(S, m)).join('') : '<li class="muted small">No messages yet. Say hello.</li>'}</ol>
      <form id="msg-form" class="msg-compose">
        <div class="grid2">
          <label class="field"><span class="field-label">About a lecturer (optional)</span><select name="about"><option value="">No lecturer</option>${facOpts.map(f => opt(f.id, f.full_name, st.about)).join('')}</select></label>
          <label class="field"><span class="field-label">Term</span><select name="term">${App.activeTerms().map(t => opt(t.id, termLabel(S, t.id), App.term)).join('')}</select></label>
        </div>
        <label class="field"><span class="field-label">Message to ${esc(sel.name)}</span><textarea name="body" rows="3" required maxlength="4000"></textarea></label>
        <button class="btn btn-primary">Send</button>
      </form>` : '<p>No one to message yet.</p>'}
    </section>
  </div>`;

  on(el, 'click', '[data-with]', (e, b) => { st.with = b.dataset.with; st.about = ''; App.render(); $('#msg-form textarea')?.focus(); });
  const form = $('#msg-form', el);
  if (form) form.onsubmit = async e => {
    e.preventDefault();
    const body = form.body.value.trim(); if (!body) { form.body.focus(); return; }
    try {
      await App.be.sendDirectMessage(sel.id, body, form.about.value ? { faculty_id: form.about.value, term_id: form.term.value } : {});
      st.about = ''; toast(`Sent to ${sel.name}.`); await App.refresh(); $('#msg-form textarea')?.focus();
    } catch (er) { toast(er.message, 'error'); }
  };
  // Opening a conversation marks it read.
  if (sel && unreadFrom(sel.id)) App.be.markMessagesRead(sel.id).then(() => App.refresh());
}

function bubble(S, m) {
  const mine = m.from_user_id === S.me.id;
  let about = '';
  if (m.faculty_id) {
    const lim = m.term_id && S.ix.fac.has(m.faculty_id) ? loadOf(S, m.faculty_id, m.term_id).limit : (S.limits?.[m.term_id]?.get(m.faculty_id) ?? S.settings.course_limit);
    const n = m.term_id ? (S.ix.secByTermFac.get(m.term_id + '|' + m.faculty_id) || []).length : null;
    about = `<span class="bubble-about">About <b>${esc(facName(S, m.faculty_id))}</b>${m.term_id ? ` · ${esc(termLabel(S, m.term_id))} · ${n} of ${lim} courses` : ''}</span>`;
  }
  return `<li class="bubble ${mine ? 'bubble-me' : 'bubble-them'}">${about}<p>${esc(m.body)}</p>
    <span class="small muted">${mine ? 'You' : esc(S.ix.user.get(m.from_user_id)?.full_name || '')} · ${fmtDateTime(m.at)}${mine ? (m.read_at ? ' · Read' : ' · Sent') : ''}</span></li>`;
}
