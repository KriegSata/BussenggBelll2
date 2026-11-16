function planTableBundle(tables, guests) {
  if (!Number.isInteger(guests) || guests < 26) return [];
  const plans = new Map([[0, []]]);
  for (const table of tables.filter(table => table.status === 'AVAILABLE')) {
    for (const [capacity, plan] of [...plans]) {
      const total = capacity + (table.available_seats ?? table.capacity);
      const next = [...plan, table];
      if (!plans.has(total) || plans.get(total).length > next.length) plans.set(total, next);
    }
  }
  const capacity = Math.min(...[...plans.keys()].filter(capacity => capacity >= guests));
  return plans.get(capacity) || [];
}
if (typeof module !== 'undefined') module.exports = { planTableBundle };
