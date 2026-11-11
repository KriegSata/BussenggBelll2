function createExportOptions({ $, escapeHTML, today }) {
  const dialog = $('#export-dialog');
  const form = $('#export-options-form');
  let config, busy = false, trigger;
  function open(options) {
    if (busy) return;
    config = options;
    trigger = document.activeElement;
    $('#export-title').textContent = options.title;
    $('#export-confirm').textContent = options.actionLabel || 'Export';
    $('#export-sections').innerHTML = options.sections.map(section => `<label><input type="checkbox" name="section" value="${escapeHTML(section.id)}"${section.selected === false ? '' : ' checked'}><span>${escapeHTML(section.label)}</span></label>`).join('');
    $('#export-from').value = options.from || today();
    $('#export-to').value = options.to || today();
    $('#export-date-note').textContent = options.dateNote || 'Dates include the full day in Manila time.';
    $('#export-error').hidden = true;
    dialog.showModal();
  }
  $('#export-cancel').addEventListener('click', () => { if (!busy) dialog.close(); });
  dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
  dialog.addEventListener('close', () => { trigger?.focus(); });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy || !config) return;
    const sections = [...form.querySelectorAll('[name="section"]:checked')].map(input => input.value);
    const from = $('#export-from').value, to = $('#export-to').value;
    const error = $('#export-error');
    error.hidden = true;
    if (!sections.length || !from || !to || from > to) {
      error.textContent = !sections.length ? 'Select at least one section.' : 'Choose a valid date range.';
      error.hidden = false;
      return;
    }
    busy = true;
    form.querySelectorAll('input,button').forEach(control => { control.disabled = true; });
    const label = $('#export-confirm').textContent;
    $('#export-confirm').textContent = 'Preparing…';
    try {
      const finish = await config.prepare({ sections, from, to });
      dialog.close();
      await finish();
    } catch (failure) {
      if (!dialog.open) dialog.showModal();
      error.textContent = failure.message || 'Could not prepare the export. Try again.';
      error.hidden = false;
    } finally {
      busy = false;
      form.querySelectorAll('input,button').forEach(control => { control.disabled = false; });
      $('#export-confirm').textContent = label;
    }
  });
  return { open };
}
