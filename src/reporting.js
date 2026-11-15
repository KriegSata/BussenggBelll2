const dayMs = 86400000;
const shiftDate = (date, days) => new Date(Date.parse(`${date}T00:00:00Z`) + days * dayMs).toISOString().slice(0, 10);
function reportRange(url, instant = new Date()) {
  const period = url.searchParams.get('period') || 'monthly';
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' }).format(instant);
  let days = { daily: 1, weekly: 7, monthly: 30, quarterly: 90 }[period];
  let start, end = today;
  if (period === 'custom') {
    start = url.searchParams.get('start'); end = url.searchParams.get('end');
    for (const date of [start, end]) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '') || !Number.isFinite(Date.parse(`${date}T00:00:00Z`)) || new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date) throw new Error('A valid start and end date are required.');
    }
    if (start > end) throw new Error('A valid date range is required: start must be before end.');
    days = Math.round((Date.parse(end) - Date.parse(start)) / dayMs) + 1;
  } else {
    if (!Number.isInteger(days)) throw new Error('A valid reporting period is required.');
    start = shiftDate(end, 1 - days);
  }
  return { period, days, start, end, previous: { start: shiftDate(start, -days), end: shiftDate(start, -1) } };
}
function reportDate(column, range) {
  if (typeof range === 'number') return `(${column} AT TIME ZONE 'Asia/Manila')::date BETWEEN (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Manila')::date - INTERVAL '${range - 1} days' AND (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Manila')::date`;
  return `(${column} AT TIME ZONE 'Asia/Manila')::date BETWEEN DATE '${range.start}' AND DATE '${range.end}'`;
}
async function reportTotals(db, range) {
  return db.prepare(`SELECT
    (SELECT COALESCE(SUM(si.kilos),0) FROM service_logs si WHERE si.kind='LEFTOVER' AND si.decision='DISCARD' AND ${reportDate('si.created_at', range)}
      AND NOT EXISTS (SELECT 1 FROM custody_receipts c JOIN reversals r ON r.receipt_id=c.id WHERE c.source_type='SERVICE_LOG' AND c.source_reference='SERVICE-' || si.id)) AS waste,
    (SELECT COALESCE(SUM(si.kilos),0) FROM service_logs si WHERE si.kind IN ('DISPLAY','REFILL') AND ${reportDate('si.created_at', range)}
      AND NOT EXISTS (SELECT 1 FROM custody_receipts c JOIN reversals r ON r.receipt_id=c.id WHERE c.source_type='SERVICE_LOG' AND c.source_reference='SERVICE-' || si.id))
      + (SELECT COALESCE(SUM(t.cooked_kilos),0) FROM takeout_movements t WHERE t.action='SERVE' AND ${reportDate('t.created_at', range)}) AS kilos_out,
    (SELECT COUNT(*) FROM takeout_movements t WHERE t.action='SERVE' AND t.cooked_kilos IS NULL AND ${reportDate('t.created_at', range)}) AS unweighed_takeouts,
    (SELECT COALESCE(SUM(total_estimate),0) FROM purchase_requests WHERE status IN ('APPROVED','PENDING_PAYMENT','PARTIAL','PAID') AND ${reportDate('approved_at', range)}) AS estimated,
    (SELECT COALESCE(SUM(amount),0) FROM payments WHERE status='RELEASED' AND ${reportDate('released_at', range)}) AS paid`).get();
}
module.exports = { reportRange, reportDate, reportTotals };
