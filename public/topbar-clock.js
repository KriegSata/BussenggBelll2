function createTopbarClock({ document = globalThis.document, window = globalThis.window, now = () => new Date() } = {}) {
  const clock = document.getElementById('topbar-clock');
  const dateNode = document.getElementById('topbar-date');
  const timeNode = document.getElementById('topbar-time');
  const dateFormat = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  const timeFormat = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true });
  function update() {
    const instant = new Date(now());
    const date = dateFormat.format(instant), time = timeFormat.format(instant);
    dateNode.textContent = date; timeNode.textContent = time;
    clock.dateTime = instant.toISOString();
    clock.setAttribute('aria-label', `${date}, ${time}, Cebu time`);
  }
  update();
  const timer = window.setInterval(update, 1000);
  window.addEventListener('focus', update);
  document.addEventListener('visibilitychange', update);
  return { update, stop: () => window.clearInterval(timer) };
}
if (typeof module !== 'undefined') module.exports = { createTopbarClock };
