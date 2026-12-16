// Adjunct Contracts Tracker: pipeline Drafted > Approved > Issued > Signed with overdue alerts.
import { esc, $, on, toast, modal, opt, field, kpi } from '../ui.js';
import { facName, courseOf, termLabel, fmtDate, today, daysBetween, isActiveTerm } from '../rules.js';
import { exportCSV, exportXLSX } from '../export.js';

const STAGES = ['drafted', 'approved', 'issued', 'signed'];
const CAP = s => s[0].toUpperCase() + s.slice(1);

export function render(App, el) {
  const S = App.S; const canEdit = App.role === 'contracts_officer';
  const list = S.contracts.filter(c => !c.term_id || isActiveTerm(S, c.term_id));
  const overdue = c => c.status !== 'signed' && c.due_date && c.due_date < today();
  const teachingUnsigned = S.sections.filter(s => isActiveTerm(S, s.term_id) && s.faculty_id && S.ix.fac.get(s.faculty_id)?.type === 'adjunct' && s.status !== 'withdrawn')
    .filter(s => { const c = S.contracts.find(c => (c.section_ids || []).includes(s.id)); return !c || c.status !== 'signed'; });
  const cols = [
    { label: 'Adjunct', get: c => facName(S, c.faculty_id) }, { label: 'Term', get: c => termLabel(S, c.term_id) },
    { label: 'Courses', get: c => secLabels(S, c) }, { label: 'Rate', get: c => c.rate }, { label: 'Currency', get: c => c.currency },
    { label: 'Hours', get: c => c.hours }, { label: 'Value', get: c => (c.rate || 0) * (c.hours || 0) }, { label: 'Status', get: c => CAP(c.status) },
    { label: 'Due', get: c => c.due_date || '' }, { label: 'Start', get: c => c.start_date || '' }, { label: 'End', get: c => c.end_date || '' }, { label: 'Documents', get: c => (c.documents || []).join('; ') },
  ];
  el.innerHTML = `<div class="toolbar">${canEdit ? '<button class="btn btn-primary" id="new-ctr">New contract</button>' : '<span class="muted small">Read-only: the Contracts/Admin officer manages contracts.</span>'}
    <div class="toolbar-end"><button class="btn" data-x="csv">CSV</button><button class="btn" data-x="xlsx">Excel</button></div></div>
    <div class="kpis">${STAGES.map(s => kpi(CAP(s), list.filter(c => c.status === s).length, s === 'signed' ? 'blue' : ''))}
      ${kpi('Overdue', list.filter(overdue).length, list.some(overdue) ? 'red' : '')}${kpi('Adjuncts teaching without a signed contract', teachingUnsigned.length, teachingUnsigned.length ? 'amber' : '')}</div>
    ${list.filter(overdue).length ? `<div class="notice notice-red" role="alert"><b>Overdue:</b> ${list.filter(overdue).map(c => `${esc(facName(S, c.faculty_id))} (${CAP(c.status)}, due ${fmtDate(c.due_date)})`).join('; ')}</div>` : ''}
    <div class="pipeline">${STAGES.map(st => `<section class="pipe-col pipe-${st}" aria-labelledby="pc-${st}"><h2 id="pc-${st}">${CAP(st)} <span class="count">${list.filter(c => c.status === st).length}</span></h2>
      ${list.filter(c => c.status === st).map(c => `<article class="pipe-card ${overdue(c) ? 'is-overdue' : ''}">
        <b>${esc(facName(S, c.faculty_id))}</b><span class="small">${esc(secLabels(S, c) || 'No sections linked')}</span>
        <span class="small">${esc(c.currency)} ${(c.rate || 0).toLocaleString('en-GB')}/hr × ${c.hours || 0} h</span>
        <span class="small ${overdue(c) ? 'txt-red' : ''}">Due ${fmtDate(c.due_date)}${overdue(c) ? ` · ${daysBetween(c.due_date, today())} days overdue` : ''}</span>
        ${(c.documents || []).length ? `<span class="small">📄 ${esc(c.documents.join(', '))}</span>` : ''}
        ${canEdit ? `<div class="pipe-act">${st !== 'signed' ? `<button class="btn btn-sm btn-primary" data-adv="${c.id}">Mark ${CAP(STAGES[STAGES.indexOf(st) + 1])}</button>` : ''}<button class="btn btn-sm btn-ghost" data-ced="${c.id}">Edit</button></div>` : ''}
      </article>`).join('') || '<p class="muted small">None</p>'}</section>`).join('')}</div>`;
  on(el, 'click', '[data-adv]', async (e, b) => {
    const c = S.contracts.find(x => x.id === b.dataset.adv);
    await App.be.saveContract({ id: c.id, status: STAGES[STAGES.indexOf(c.status) + 1] }); toast('Contract moved on.'); App.refresh();
  });
  on(el, 'click', '[data-ced]', (e, b) => contractDialog(App, S.contracts.find(x => x.id === b.dataset.ced)));
  const n = $('#new-ctr', el); if (n) n.onclick = () => contractDialog(App, null);
  on(el, 'click', '[data-x]', (e, b) => (b.dataset.x === 'csv' ? exportCSV : exportXLSX)('adjunct-contracts', cols, list, 'Contracts'));
}

const secLabels = (S, c) => (c.section_ids || []).map(id => S.ix.sec.get(id)).filter(Boolean).map(s => `${courseOf(S, s).code} ${s.section_no}`).join(', ');

async function contractDialog(App, c) {
  const S = App.S;
  const adj = S.faculty.filter(f => f.type === 'adjunct');
  const term = c?.term_id || App.term;
  const secs = S.sections.filter(s => s.term_id === term && s.faculty_id && S.ix.fac.get(s.faculty_id)?.type === 'adjunct');
  const r = await modal({
    title: c ? 'Edit contract' : 'New adjunct contract', wide: true,
    body: `<div class="grid2">
      ${field('Adjunct', `<select name="faculty_id" required>${adj.map(f => opt(f.id, f.full_name, c?.faculty_id)).join('')}</select>`)}
      ${field('Term', `<select name="term_id">${App.activeTerms().map(t => opt(t.id, termLabel(S, t.id), term)).join('')}</select>`)}
      ${field('Courses covered', `<select name="section_ids" multiple size="5">${secs.map(s => `<option value="${s.id}" ${(c?.section_ids || []).includes(s.id) ? 'selected' : ''}>${esc(courseOf(S, s).code)} ${esc(s.section_no)} · ${esc(S.ix.fac.get(s.faculty_id).full_name)}</option>`).join('')}</select>`, 'Ctrl/Cmd-click to choose several.')}
      ${field('Status', `<select name="status">${STAGES.map(s => opt(s, CAP(s), c?.status || 'drafted')).join('')}</select>`)}
      ${field('Rate per hour', `<input type="number" min="0" name="rate" value="${esc(c?.rate ?? '')}">`)}${field('Hours', `<input type="number" min="0" name="hours" value="${esc(c?.hours ?? '')}">`)}
      ${field('Start date', `<input type="date" name="start_date" value="${esc(c?.start_date || '')}">`)}${field('End date', `<input type="date" name="end_date" value="${esc(c?.end_date || '')}">`)}
      ${field('Due (must be signed by)', `<input type="date" name="due_date" value="${esc(c?.due_date || '')}">`)}
      ${field('Documents (file names, comma-separated)', `<input name="documents" value="${esc((c?.documents || []).join(', '))}">`, 'In the live system these upload to private storage.')}
    </div>`,
    actions: [{ label: 'Cancel', value: 'cancel', noValidate: true }, { label: 'Save', value: 'save', primary: true }],
  });
  if (r.value !== 'save') return;
  const d = r.data; const ids = [...r.form.section_ids.selectedOptions].map(o => o.value);
  await App.be.saveContract({ ...(c ? { id: c.id } : {}), faculty_id: d.faculty_id, term_id: d.term_id, section_ids: ids, status: d.status, rate: +d.rate || 0, hours: +d.hours || 0, start_date: d.start_date || null, end_date: d.end_date || null, due_date: d.due_date || null, documents: d.documents.split(',').map(x => x.trim()).filter(Boolean) });
  toast('Contract saved.'); App.refresh();
}
