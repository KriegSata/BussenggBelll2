function createLoginUI({ document = globalThis.document, window = globalThis.window, fetch = globalThis.fetch, onSignedIn, now = Date.now }) {
  const node = id => document.getElementById(id);
  const form = node('login-form'), username = node('login-username'), password = node('login-password');
  const toggle = node('login-password-toggle'), submit = node('login-submit'), label = node('login-submit-label');
  const error = node('login-error'), notice = node('login-notice'), caps = node('login-caps-lock');
  const spinner = form.querySelector('.login-spinner'), progress = node('login-progress');
  let busy = false, retryAt = 0, cooldownTimer;
  function notify(message) { notice.textContent = message; notice.hidden = !message; }
  function showError(message, invalid = false) {
    error.textContent = message; error.hidden = !message;
    for (const input of [username, password]) {
      if (invalid) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
    }
  }
  function hidePassword() {
    password.type = 'password'; toggle.textContent = 'Show';
    toggle.setAttribute('aria-label', 'Show password'); toggle.setAttribute('aria-pressed', 'false');
  }
  toggle.addEventListener('click', () => {
    const visible = password.type === 'password';
    password.type = visible ? 'text' : 'password';
    toggle.textContent = visible ? 'Hide' : 'Show';
    toggle.setAttribute('aria-label', visible ? 'Hide password' : 'Show password');
    toggle.setAttribute('aria-pressed', String(visible));
  });
  function capsLock(event) {
    if (typeof event.getModifierState === 'function') caps.hidden = !event.getModifierState('CapsLock');
  }
  // Observe the whole page, including keyboard activity before a field receives focus.
  for (const event of ['keydown', 'keyup', 'pointerdown']) window.addEventListener(event, capsLock, true);
  for (const input of [username, password]) input.addEventListener('input', () => { if (!retryAt && !busy) showError(''); });
  function updateButton() {
    const seconds = Math.max(0, Math.ceil((retryAt - now()) / 1000));
    submit.disabled = busy || seconds > 0;
    label.textContent = busy ? 'Signing in…' : seconds ? `Try again in ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` : 'Log in';
    spinner.hidden = !busy;
    if (retryAt && !seconds) {
      retryAt = 0; window.clearInterval(cooldownTimer); showError(''); notify('You can try signing in again.');
    }
  }
  function cooldown(value) {
    const seconds = /^\d+$/.test(value || '') ? Number(value) : Math.ceil((Date.parse(value) - now()) / 1000);
    retryAt = now() + Math.max(1, Math.min(Number.isFinite(seconds) ? seconds : 900, 86400)) * 1000;
    window.clearInterval(cooldownTimer); cooldownTimer = window.setInterval(updateButton, 1000);
  }
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy || retryAt > now() || !form.reportValidity()) return;
    busy = true; notify(''); showError(''); hidePassword();
    // Copy values before disabling controls; never store credentials in browser storage.
    const body = JSON.stringify({username: username.value.trim(), password: password.value});
    username.disabled = true; password.disabled = true; toggle.disabled = true;
    form.setAttribute('aria-busy', 'true'); progress.textContent = 'Signing in…'; updateButton();
    try {
      let response;
      try { response = await fetch('/api/login', { method: 'POST', headers: {'content-type': 'application/json'}, body, signal: AbortSignal.timeout(12000) }); }
      catch { throw new Error('Could not reach the server. Check your connection and try again.'); }
      const result = await response.json().catch(() => null);
      if (response.status === 429) {
        cooldown(response.headers.get('Retry-After'));
        throw new Error('Too many sign-in attempts. Wait for the timer before trying again.');
      }
      if (response.status === 401) { showError('Incorrect username or password. Check both and try again.', true); return; }
      if (!response.ok || !result) throw new Error(response.status >= 500 ? 'Sign-in is temporarily unavailable. Please try again shortly.' : 'Could not sign in. Refresh the page and try again.');
      password.value = '';
      try {
        if (await onSignedIn() === false) throw new Error('Session ended.');
      } catch { throw new Error('Sign-in succeeded, but the workspace could not load. Check your connection and try again.'); }
      form.reset(); hidePassword();
    } catch (failure) { showError(failure.message); }
    finally {
      busy = false; username.disabled = false; password.disabled = false; toggle.disabled = false;
      form.setAttribute('aria-busy', 'false'); progress.textContent = ''; updateButton();
      if (!error.hidden) error.focus({preventScroll: true});
    }
  });
  // Match the visible viewport when a phone's keyboard or browser toolbar changes it.
  function updateViewport() {
    const viewport = window.visualViewport;
    const scale = Number.parseFloat(window.getComputedStyle(document.documentElement).zoom) || 1;
    const height = viewport?.height || window.innerHeight;
    document.documentElement.style.setProperty('--login-viewport-height', `${height / scale}px`);
    document.documentElement.style.setProperty('--login-viewport-top', `${(viewport?.offsetTop || 0) / scale}px`);
    const editing = [username, password, node('new-account-password'), node('confirm-account-password')].includes(document.activeElement);
    document.body.classList.toggle('login-keyboard-open', editing && height < window.innerHeight - 100);
    document.body.classList.toggle('login-short-viewport', height / scale < 460);
  }
  window.visualViewport?.addEventListener('resize', updateViewport);
  window.visualViewport?.addEventListener('scroll', updateViewport);
  window.addEventListener('resize', updateViewport);
  form.addEventListener('focusin', updateViewport);
  form.addEventListener('focusout', () => window.setTimeout(updateViewport, 0));
  const changeForm = node('change-password-form');
  changeForm?.addEventListener('focusin', updateViewport);
  changeForm?.addEventListener('focusout', () => window.setTimeout(updateViewport, 0));
  window.addEventListener('pagehide', hidePassword);
  updateViewport();
  try {
    const reason = window.sessionStorage.getItem('tong:login-notice');
    window.sessionStorage.removeItem('tong:login-notice');
    if (reason === 'expired') notify('Your session ended. Sign in again. Your unsent entries are saved on this device.');
    if (reason === 'logout') notify('You’re signed out. Your unsent entries are saved on this device.');
  } catch { /* Sign-in remains available when storage is disabled. */ }
  return { notify };
}
if (typeof module !== 'undefined') module.exports = { createLoginUI };
