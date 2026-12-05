function createExportUI({ api, state, $, escapeHTML: esc, today }) {
  const options = createExportOptions({ $, escapeHTML: esc, today });
  const stockChoices = [{ id: 'raw', label: 'Raw food' }, { id: 'grocery', label: 'Grocery' }, { id: 'takeout', label: 'Available for takeout' }];
  const reportChoices = [
    ['summary', 'KPI summary'], ['waste', 'Waste by dish'], ['trend', 'Waste trend'],
    ['inventory', 'Stock balances and movements'], ['turnover', 'Inventory turnover'],
    ['kitchenMovements', 'Kitchen Movements — pull-outs and returns'],
    ['purchases', 'Purchase requests'], ['payments', 'Payments'], ['suppliers', 'Supplier performance'],
    ['cost', 'Cost tracking and variance'], ['fulfillment', 'Request fulfillment times'],
    ['service', 'Service food-cost estimate'], ['forecast', 'Demand forecast'], ['eod', 'Staff EOD reports']
  ].map(([id, label]) => ({ id, label }));
  const activityChoices = [['DELIVERY', 'Deliveries'], ['BATCH', 'Cooking'], ['SERVICE_LOG', 'Service activity'], ['TAKEOUT', 'Takeout'], ['OTHER', 'Other handoffs and corrections']].map(([id, label]) => ({ id, label }));
  const dateText = value => new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium', timeStyle: 'medium' }).format(new Date(value));
  const query = ({ from, to }) => `?period=custom&start=${encodeURIComponent(from)}&end=${encodeURIComponent(to)}`;
  const clean = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:/.test(value) && Number.isFinite(Date.parse(value)) ? dateText(value) : value == null ? '' : typeof value === 'object' ? JSON.stringify(value) : value;
  const table = (title, data, columns) => ({ title, headers: columns.map(([label]) => label), rows: data.map(row => columns.map(([, key]) => clean(typeof key === 'function' ? key(row) : row[key]))) });
  const download = (blob, filename) => {
    const url = URL.createObjectURL(blob), link = document.createElement('a');
    link.href = url; link.download = filename; document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  function csv(sections, title, subtitle) {
    const cell = value => {
      const text = String(value ?? '');
      const safe = typeof value === 'string' && (/^\s*[=+\-@]/.test(text) || /^[\t\r]/.test(text)) ? "'" + text : text;
      return '"' + safe.replaceAll('"', '""') + '"';
    };
    const rows = [[title], [subtitle]];
    for (const section of sections) rows.push([], [section.title], section.headers, ...section.rows);
    return new Blob(['\uFEFF' + rows.map(row => row.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  }
  async function print(sections, title, subtitle) {
    const frame = document.createElement('iframe');
    frame.title = 'Print preview'; frame.className = 'export-print-frame';
    const loaded = new Promise(resolve => frame.addEventListener('load', resolve, { once: true }));
    frame.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>@page{size:landscape;margin:12mm}body{font:12px Arial,sans-serif;color:#0a2152}h1{font-size:22px}h2{font-size:16px;margin-top:24px}p{white-space:pre-line}table{width:100%;border-collapse:collapse;margin-bottom:20px}th,td{padding:7px;text-align:left;border:1px solid #c1d2ea;overflow-wrap:anywhere}th{background:#e4edf9}thead{display:table-header-group}tr{break-inside:avoid}h2{break-after:avoid}</style></head><body><h1>${esc(title)}</h1><p>${esc(subtitle)}</p>${sections.map(section => `<section><h2>${esc(section.title)}</h2><table><thead><tr>${section.headers.map(label => `<th>${esc(label)}</th>`).join('')}</tr></thead><tbody>${section.rows.length ? section.rows.map(row => `<tr>${row.map(value => `<td>${esc(value)}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${section.headers.length}">No records for this selection.</td></tr>`}</tbody></table></section>`).join('')}</body></html>`;
    document.body.append(frame);
    await loaded;
    const finish = () => { frame.remove(); window.focus(); };
    frame.contentWindow.addEventListener('afterprint', finish, { once: true });
    frame.contentWindow.focus(); frame.contentWindow.print();
  }
  async function stock(selection) {
    const data = await api('/api/exports/stock' + query(selection) + '&sections=' + selection.sections.join(','));
    return data.sections.map(section => ({ ...section, rows: section.rows.map(row => row.map(clean)) }));
  }
  async function activity(selection) {
    const { receipts } = await api('/api/custody' + query(selection));
    const known = activityChoices.filter(choice => choice.id !== 'OTHER').map(choice => choice.id);
    return selection.sections.map(key => table(activityChoices.find(choice => choice.id === key).label,
      receipts.filter(row => key === 'OTHER' ? !known.includes(row.source_type) : row.source_type === key),
      [['Date / time (Manila)', 'created_at'], ['Reference', 'receipt_number'], ['Person', 'actor_name'], ['Role', 'actor_role'], ['Action', 'action'], ['Items', row => { try { return JSON.parse(row.items_json).map(item => `${item.name || item.stockItemId || 'Item'}: ${item.kilos ?? item.rawKilos ?? item.quantity ?? ''}`).join('; '); } catch { return row.items_json; } }], ['Quantity', 'kilos'], ['Status', row => row.reversed ? 'Reversed' : 'Recorded']]));
  }
  async function eod(selection) {
    const result = [], service = $('#eod-service')?.value || 'ALL';
    for (let day = Date.parse(selection.from + 'T00:00:00Z'); day <= Date.parse(selection.to + 'T00:00:00Z'); day += 86400000) {
      const date = new Date(day).toISOString().slice(0, 10);
      const report = await api(`/api/eod?date=${date}&service=${encodeURIComponent(service)}`);
      const title = `${date} · ${service} · ${state.user.name}`;
      if (selection.sections.includes('summary')) result.push(table(`${title} — summary`, Object.entries({ ...report.totals, ...(report.kitchen || {}) }).filter(([, value]) => value !== null).map(([name, value]) => ({ name: name.replaceAll('_', ' '), value })), [['Metric', 'name'], ['Value', 'value']]));
      if (selection.sections.includes('activity')) result.push(table(`${title} — recorded activity`, report.entries, report.role === 'ACCOUNTANT'
        ? [['Time (Manila)', 'created_at'], ['Payment', 'reference'], ['Purchase', 'purchase_reference'], ['Amount (PHP)', 'amount'], ['Method', 'method'], ['Status', 'status']]
        : [['Time (Manila)', 'created_at'], ['Reference', 'reference'], ['Action', 'action'], ['Service', 'service'], ['Quantity (kg)', 'kilos'], ['Details', 'condition'], ['Status', row => row.reversed ? 'Reversed' : 'Recorded']]));
      if (selection.sections.includes('deliveries')) result.push(table(`${title} — deliveries`, report.deliveries || [], [['Time (Manila)', 'created_at'], ['Supplier', 'supplier_name'], ['Reference', 'source_reference'], ['Accepted (kg)', 'kilos'], ['Condition', 'condition']]));
      if (selection.sections.includes('spoilage')) result.push(table(`${title} — submitted spoilage`, report.submission?.spoilage || [], [['Dish', 'name'], ['Quantity (kg)', 'kilos'], ['Reason', 'reason'], ['Service', 'service']]));
      if (selection.sections.includes('submission')) {
        let payload = report.submission?.payload || {};
        if (typeof payload === 'string') payload = JSON.parse(payload);
        result.push(table(`${title} — saved EOD details`, Object.entries(payload).map(([name, value]) => ({ name, value })), [['Field', 'name'], ['Saved value', 'value']]));
      }
    }
    return result;
  }
  async function reports(selection) {
    const output = [], q = query(selection), memo = new Map();
    const get = endpoint => { if (!memo.has(endpoint)) memo.set(endpoint, api('/api/reports/' + endpoint + q)); return memo.get(endpoint); };
    for (const key of selection.sections) {
      if (key === 'summary') {
        const data = await get('summary');
        output.push({ title: 'KPI summary', headers: ['Metric', 'Selected period', 'Previous period'], rows: [['Discarded waste (kg)', 'waste'], ['Total kilos out (kg)', 'kilos_out'], ['Estimated purchases (PHP)', 'estimated'], ['Payments released (PHP)', 'paid']].map(([label, name]) => [label, data.current[name], data.previous[name]]) });
      } else if (key === 'inventory') output.push(...await stock({ ...selection, sections: ['raw', 'grocery', 'takeout'] }));
      else if (key === 'kitchenMovements') {
        const { movements } = await api(`/api/kitchen-movements?from=${encodeURIComponent(selection.from)}&to=${encodeURIComponent(selection.to)}`);
        output.push(table('Kitchen Movements', movements, [
          ['Date / time (Manila)', 'createdAt'], ['Item', 'itemName'],
          ['Action', row => row.action === 'ISSUE' ? 'Pull Out' : 'Pull Back'],
          ['Quantity', 'quantity'], ['Unit', 'unit'], ['Staff', 'staffName'], ['Note', 'note']
        ]));
      }
      else if (key === 'waste') output.push(table('Waste by dish', (await get('waste')).wasteByDish, [['Dish', 'name'], ['Discarded (kg)', 'total_kilos'], ['Occurrences', 'occurrences'], ['Reasons', 'reasons']]));
      else if (key === 'trend') output.push(table('Waste trend', (await get('waste')).wasteByTime, [['Date', 'date'], ['Discarded (kg)', 'total_kilos']]));
      else if (key === 'turnover') output.push(table('Inventory turnover — current balances; movements in selected period', (await get('inventory-turnover')).turnover, [['Item', 'name'], ['Received (kg)', 'received'], ['Consumed (kg)', 'consumed'], ['Current on hand', 'on_hand'], ['Turnover ratio', 'turnover_ratio']]));
      else if (key === 'suppliers') output.push(table('Supplier performance', (await get('supplier-performance')).suppliers, [['Supplier', 'supplier_name'], ['Deliveries', 'delivery_count'], ['Accepted (kg)', 'total_accepted'], ['Rejected (kg)', 'total_rejected'], ['Quality (%)', 'quality_score'], ['Last delivery', 'last_delivery']]));
      else if (key === 'cost') output.push(table('Cost tracking and variance by invoiced item', (await get('cost-tracking')).items||[], [['Item', 'name'], ['Unit', 'unit'], ['Invoiced quantity', 'invoiced_quantity'], ['Estimated cost (PHP)', 'estimated_cost'], ['Actual invoice cost (PHP)', 'actual_cost'], ['Variance (PHP)', 'variance']]));
      else if (key === 'fulfillment') output.push(table('Request fulfillment times', (await get('fulfillment-times')).requests, [['Request', 'reference'], ['Service', 'service'], ['Status', 'status'], ['Approval (min)', 'approval_minutes'], ['Fulfillment (min)', 'fulfillment_minutes'], ['Total (min)', 'total_minutes']]));
      else if (key === 'service') output.push(table('Service food-cost estimate', (await get('service-cost')).services, [['Service', 'service'], ['Batches', 'batches'], ['Raw input (kg)', 'raw_kilos'], ['Cooked output (kg)', 'cooked_kilos'], ['Estimated cost (PHP)', 'estimated_food_cost']]));
      else if (key === 'forecast') output.push(table('Demand forecast — next 2 weeks based on selected period', (await get('forecast')).forecast, [['Item', 'name'], ['Observed usage (kg)', 'consumed_kilos'], ['Weekly average (kg)', 'avg_weekly_kilos'], ['Next 2 weeks (kg)', 'forecast_next_2_weeks'], ['Suggested reorder (kg)', 'suggested_reorder_kilos']]));
      else if (key === 'eod') {
        const data = await api('/api/eod/submissions' + q);
        output.push(table('Staff EOD reports', data.reports, [['Report date', 'report_date'], ['Reference', 'reference'], ['Person', 'submitted_by_name'], ['Role', 'role'], ['Service', 'service'], ['Status', 'status'], ['Saved details', 'payload']]));
      } else if (['purchases', 'payments'].includes(key)) {
        const data = await api('/api/reports/export' + q + '&type=' + key + '&format=json');
        output.push(table(key === 'purchases' ? 'Purchase requests' : 'Payments', data.rows, data.columns.map(name => [name.replaceAll('_', ' '), name])));
      }
    }
    return output;
  }
  function open(scope, format, preset) {
    const stockScope = ['stock', 'takeout'].includes(scope), end = today();
    let from = end, to = end;
    if (scope === 'reports') {
      const period = $('#reports-period').value;
      from = period === 'custom' ? $('#reports-start').value : new Date(Date.parse(end + 'T00:00:00Z') - (({ weekly: 7, monthly: 30, quarterly: 90 }[period] || 30) - 1) * 86400000).toISOString().slice(0, 10);
      to = period === 'custom' ? $('#reports-end').value : end;
    } else if (scope === 'eod') from = to = $('#eod-date')?.value || end;
    let sections = stockScope ? stockChoices.filter(choice => state.user.role !== 'ONLINE_MARKETING' || choice.id === 'takeout')
      : scope === 'reports' ? reportChoices.filter(choice => !['eod', 'kitchenMovements'].includes(choice.id) || ['OWNER', 'MANAGER'].includes(state.user.role))
      : scope === 'activity' ? activityChoices
      : [{ id: 'summary', label: 'Summary' }, { id: 'activity', label: state.user.role === 'ACCOUNTANT' ? 'Payments' : 'Recorded activity' }, { id: 'submission', label: 'Saved EOD details' }, state.user.role === 'ACCOUNTANT' ? { id: 'deliveries', label: 'Deliveries' } : { id: 'spoilage', label: 'Submitted spoilage' }];
    sections = sections.map(section => ({ ...section, selected: preset ? section.id === preset : scope === 'takeout' ? section.id === 'takeout' : true }));
    const title = { stock: 'Stock on hand', takeout: 'Takeout availability', reports: 'Reports', activity: 'Recent activity', eod: 'End-of-day reports' }[scope];
    const actorId = state.user.id;
    options.open({ title: `${format === 'print' ? 'Print / Save PDF' : 'Export'} · ${title}`, sections, from, to,
      actionLabel: format === 'print' ? 'Print / Save PDF' : format === 'xlsx' ? 'Export Excel' : 'Download CSV',
      dateNote: stockScope ? 'Balances and prices are current. Dates filter stock movements only, including the full day in Manila.' : scope === 'eod' ? 'Includes recorded activity and saved submissions for your station and selected service. Dates use Manila time.' : 'Dates include the full day in Manila. Stock balances and prices are current.',
      prepare: async selection => {
        if (state.user.id !== actorId) throw new Error('The station changed. Reopen export.');
        const data = await (stockScope ? stock(selection) : scope === 'reports' ? reports(selection) : scope === 'activity' ? activity(selection) : eod(selection));
        if (state.user.id !== actorId) throw new Error('The station changed. Reopen export.');
        const heading = `Tong Seafood Buffet — ${title}`;
        const subtitle = `${selection.from} – ${selection.to} · Manila\nGenerated ${dateText(new Date())}${stockScope || selection.sections.includes('inventory') ? '\nBalances and prices are current; movement dates use the selected range.' : ''}`;
        return () => format === 'print' ? print(data, heading, subtitle) : download(format === 'xlsx' ? createExportWorkbook(data, heading, subtitle) : csv(data, heading, subtitle), `${scope}-${selection.from}-to-${selection.to}.${format}`);
      }
    });
  }
  function backups(items, selected) {
    const selectedDate = items.find(item => item.name === selected)?.created;
    const day = selectedDate ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(selectedDate)) : today();
    options.open({ title: 'Download backups', actionLabel: 'Download', from: day, to: day,
      sections: items.map(item => ({ id: item.name, label: `${item.name} · ${dateText(item.created)}`, selected: item.name === selected })),
      dateNote: 'Dates filter when backups were created. Each selected backup contains its complete saved database.',
      prepare: async selection => {
        const names = selection.sections.filter(name => { const item = items.find(item => item.name === name); const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(item.created)); return date >= selection.from && date <= selection.to; });
        if (!names.length) throw new Error('No selected backups fall within these dates.');
        const files = Object.create(null);
        for (const name of names) {
          const response = await fetch('/api/backups/download?name=' + encodeURIComponent(name), { headers: { 'x-user-id': state.user.id } });
          if (!response.ok) throw new Error('Could not download backup. Try again.');
          files[name] = new Uint8Array(await response.arrayBuffer());
        }
        return () => names.length === 1 ? download(new Blob([files[names[0]]]), names[0]) : download(createDownloadArchive(files), `backups-${selection.from}-to-${selection.to}.zip`);
      }
    });
  }
  return { open, backups };
}
