// Small UI helpers: escaping, dialogs, toasts, badges and the workflow tracker.
import { STATUS } from './rules.js';

export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export function on(root, type, selector, fn) {
  root.addEventListener(type, e => { const t = e.target.closest(selector); if (t && root.contains(t)) fn(e, t); });
}

export function toast(msg, tone = 'ok') {
  const box = $('#toasts');
  const el = document.createElement('div');
  el.className = 'toast toast-' + tone;
  el.setAttribute('role', tone === 'error' ? 'alert' : 'status');
  el.textContent = msg;
  box.appendChild(el);
  while (box.children.length > 3) box.firstElementChild.remove(); // never let messages pile up
  setTimeout(() => el.remove(), tone === 'error' ? 9000 : 4500);
}

// Accessible modal using <dialog>. actions: [{label, value, primary, danger}]
export function modal({ title, body, actions = [{ label: 'Close', value: 'close' }], wide = false, onOpen }) {
  return new Promise(resolve => {
    const d = document.createElement('dialog');
    d.className = 'modal' + (wide ? ' modal-wide' : '');
    d.setAttribute('aria-labelledby', 'modal-title');
    d.innerHTML = `<form method="dialog" class="modal-form" novalidate>
      <header class="modal-head"><h2 id="modal-title">${esc(title)}</h2>
      <button type="button" class="icon-btn" data-close aria-label="Close dialog">✕</button></header>
      <div class="modal-body">${body}</div>
      <footer class="modal-foot">${actions.map(a => `<button type="submit" value="${esc(a.value)}" class="btn ${a.primary ? 'btn-primary' : ''} ${a.danger ? 'btn-danger' : ''}" ${a.noValidate ? 'formnovalidate' : ''}>${esc(a.label)}</button>`).join('')}</footer>
    </form>`;
    document.body.appendChild(d);
    const form = d.querySelector('form');
    let validator = null;
    d.querySelector('[data-close]').onclick = () => d.close('cancel');
    form.addEventListener('submit', e => {
      const v = e.submitter?.value;
      if (validator && v && !['cancel', 'close'].includes(v) && !e.submitter.hasAttribute('formnovalidate')) {
        const err = validator(v, form);
        if (err) { e.preventDefault(); showFormError(form, err); return; }
      }
    });
    d.addEventListener('close', () => {
      const data = Object.fromEntries(new FormData(form).entries());
      resolve({ value: d.returnValue || 'cancel', data, form });
      setTimeout(() => d.remove(), 0);
    });
    d.showModal();
    const api = { setValidator: fn => (validator = fn), el: d, form };
    if (onOpen) onOpen(api);
    const first = d.querySelector('.modal-body input, .modal-body select, .modal-body textarea, .modal-body button');
    if (first) first.focus();
  });
}
function showFormError(form, msg) {
  let el = form.querySelector('.form-error');
  if (!el) { el = document.createElement('p'); el.className = 'form-error'; el.setAttribute('role', 'alert'); form.querySelector('.modal-body').prepend(el); }
  el.textContent = msg;
}

export async function confirmBox(title, text, okLabel = 'Confirm', danger = false) {
  const r = await modal({ title, body: `<p>${esc(text)}</p>`, actions: [{ label: 'Cancel', value: 'cancel', noValidate: true }, { label: okLabel, value: 'ok', primary: !danger, danger }] });
  return r.value === 'ok';
}

export function statusBadge(status) {
  const st = STATUS[status] || { n: '', label: status };
  return `<span class="status status-${esc(status)}"><span class="status-n" aria-hidden="true">${esc(st.n)}</span>${esc(st.label)}</span>`;
}

export function flagChips(flags) {
  if (!flags.length) return '<span class="muted">None</span>';
  return flags.map(f => `<span class="flag flag-${f.tone}" ${f.title ? `title="${esc(f.title)}"` : ''}><span class="flag-dot" aria-hidden="true"></span>${esc(f.label)}</span>`).join(' ');
}

// Progress tracker for the 8 workflow stages. contract: contract record for adjuncts (or null).
export function tracker(s, { adjunct = false, contract = null } = {}) {
  const order = ['requested', 'drafted', 'sent', 'acknowledged', 'contract', 'room_confirmed', 'published', 'enrolment'];
  const names = ['Requested', 'Drafted', 'Sent to faculty', 'Acknowledged', 'Contract', 'Room / link', 'Published', 'Enrolment'];
  const rank = { requested: 0, drafted: 1, pending_override: 1, sent: 2, queried: 2, acknowledged: 3, room_confirmed: 5, published: 6 };
  let r = rank[s.status] ?? 0;
  const items = order.map((k, i) => {
    let state = i < r ? 'done' : i === r ? 'now' : 'todo';
    let sub = '';
    if (k === 'contract') {
      if (!adjunct) { state = 'na'; sub = 'Not needed'; }
      else { sub = contract ? contract.status[0].toUpperCase() + contract.status.slice(1) : 'Not started'; state = contract && contract.status === 'signed' ? 'done' : (r >= 3 ? 'now' : 'todo'); }
    }
    if (k === 'drafted' && s.status === 'pending_override') { state = 'warn'; sub = 'Awaiting Director'; }
    if (k === 'acknowledged' && s.status === 'queried') { state = 'warn'; sub = 'Queried'; }
    if (k === 'enrolment') { if (s.status === 'published') { state = 'now'; sub = s.actual_enrolment != null ? `${s.actual_enrolment}/${s.cap}` : 'Awaiting numbers'; } }
    const label = { done: 'complete', now: 'current stage', todo: 'not yet reached', na: 'not applicable', warn: 'needs attention' }[state];
    return `<li class="trk trk-${state}"><span class="trk-dot" aria-hidden="true"></span><span class="trk-name">${names[i]}</span>${sub ? `<span class="trk-sub">${esc(sub)}</span>` : ''}<span class="sr-only"> (${label})</span></li>`;
  });
  return `<ol class="tracker" aria-label="Workflow progress">${items.join('')}</ol>`;
}

export const opt = (value, label, sel) => `<option value="${esc(value)}" ${String(sel ?? '') === String(value) ? 'selected' : ''}>${esc(label)}</option>`;
export const field = (label, control, hint = '') => `<label class="field"><span class="field-label">${esc(label)}</span>${control}${hint ? `<span class="field-hint">${esc(hint)}</span>` : ''}</label>`;

export function emptyState(text) { return `<div class="empty"><p>${esc(text)}</p></div>`; }

export function kpi(label, value, tone = '', sub = '') {
  return `<div class="kpi kpi-${tone}"><span class="kpi-v">${esc(value)}</span><span class="kpi-l">${esc(label)}</span>${sub ? `<span class="kpi-s">${esc(sub)}</span>` : ''}</div>`;
}

// Paged list so big tables (500+ rows) stay fast.
export function paged(rows, page, size = 60) {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const p = Math.min(Math.max(1, page), pages);
  return { rows: rows.slice((p - 1) * size, p * size), page: p, pages, total: rows.length };
}
export function pager(info, id) {
  if (info.pages <= 1) return `<p class="muted small">${info.total} row${info.total === 1 ? '' : 's'}</p>`;
  return `<nav class="pager" aria-label="Pages">
    <button class="btn btn-sm" data-page="${id}:${info.page - 1}" ${info.page === 1 ? 'disabled' : ''}>Previous</button>
    <span>Page ${info.page} of ${info.pages} · ${info.total} rows</span>
    <button class="btn btn-sm" data-page="${id}:${info.page + 1}" ${info.page === info.pages ? 'disabled' : ''}>Next</button></nav>`;
}
