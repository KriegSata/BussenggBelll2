function createTopbarMenu({ document = globalThis.document, isBusy = () => false } = {}) {
  const root = document.getElementById('station-menu');
  const toggle = document.getElementById('station-menu-toggle');
  const panel = document.getElementById('station-menu-panel');
  function close(restoreFocus = false) {
    panel.hidden = true; toggle.setAttribute('aria-expanded', 'false');
    if (restoreFocus) toggle.focus();
  }
  toggle.addEventListener('click', () => {
    panel.hidden = !panel.hidden;
    toggle.setAttribute('aria-expanded', String(!panel.hidden));
  });
  document.addEventListener('click', event => { if (!root.contains(event.target)) close(); });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !panel.hidden) { event.preventDefault(); close(true); }
  });
  document.addEventListener('focusin', event => { if (!root.contains(event.target)) close(); });
  panel.addEventListener('click', event => {
    const action = event.target.closest('[data-task]');
    if (!action || action.hidden || isBusy()) return;
    close(); document.getElementById('task-title').focus({preventScroll: true});
  });
  function setUser(user) {
    close();
    document.getElementById('menu-user-name').textContent = user.name;
    const role = user.role.toLowerCase().replaceAll('_', ' ').replace(/\b\w/g, letter => letter.toUpperCase());
    document.getElementById('menu-user-role').textContent = `${role} · ${user.id}`;
    const oversight = ['OWNER', 'MANAGER'].includes(user.role);
    document.getElementById('station-menu-management').hidden = !oversight;
    for (const action of panel.querySelectorAll('[data-task]')) action.hidden = !oversight;
  }
  return { close, setUser };
}
if (typeof module !== 'undefined') module.exports = { createTopbarMenu };
