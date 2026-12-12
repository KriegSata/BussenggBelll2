const { randomUUID, createHash } = require('node:crypto');
const { planTableBundle } = require('../public/booking-plan');

async function install(db) {
  await require('./booking-calendar').install(db);
  await db.exec(`CREATE TABLE IF NOT EXISTS dining_tables (
    id SERIAL PRIMARY KEY, name TEXT NOT NULL UNIQUE, capacity INTEGER NOT NULL CHECK (capacity > 0),
    kind TEXT NOT NULL CHECK (kind IN ('LONG','STANDARD','ROOM')));
    CREATE TABLE IF NOT EXISTS table_bookings (
    id SERIAL PRIMARY KEY, reference TEXT NOT NULL UNIQUE, table_id INTEGER NOT NULL REFERENCES dining_tables(id),
    service_date DATE NOT NULL, service TEXT NOT NULL CHECK (service IN ('LUNCH','DINNER')),
    customer_name TEXT NOT NULL, phone TEXT NOT NULL, guests INTEGER NOT NULL CHECK (guests > 0),
    status TEXT NOT NULL DEFAULT 'BOOKED' CHECK (status IN ('BOOKED','SEATED','COMPLETED','CANCELLED')),
    submission_key TEXT NOT NULL UNIQUE, fingerprint TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP);`);
  await db.exec('ALTER TABLE table_bookings ADD COLUMN IF NOT EXISTS bundle_id INTEGER REFERENCES table_bookings(id)');
  await db.exec(`ALTER TABLE table_bookings ADD COLUMN IF NOT EXISTS payment_state TEXT NOT NULL DEFAULT 'NONE' CHECK (payment_state IN ('NONE','AWAITING','SUBMITTED','CONFIRMED','EXPIRED','DECLINED'));
    ALTER TABLE table_bookings ADD COLUMN IF NOT EXISTS hold_expires_at TIMESTAMPTZ;
    ALTER TABLE table_bookings ADD COLUMN IF NOT EXISTS payment_method TEXT CHECK (payment_method IN ('GCASH','CARD','GIFT_COUPON'));
    ALTER TABLE table_bookings ADD COLUMN IF NOT EXISTS payment_reference TEXT;
    ALTER TABLE table_bookings ADD COLUMN IF NOT EXISTS payment_amount NUMERIC(12,2);
    ALTER TABLE table_bookings ADD COLUMN IF NOT EXISTS payment_submitted_at TIMESTAMPTZ;
    ALTER TABLE table_bookings ADD COLUMN IF NOT EXISTS payment_reviewed_by TEXT REFERENCES users(id);
    ALTER TABLE table_bookings ADD COLUMN IF NOT EXISTS payment_reviewed_at TIMESTAMPTZ;
    ALTER TABLE table_bookings ADD COLUMN IF NOT EXISTS price_per_guest NUMERIC(12,2);
    ALTER TABLE table_bookings ADD COLUMN IF NOT EXISTS booking_total NUMERIC(12,2);
    ALTER TABLE table_bookings ADD COLUMN IF NOT EXISTS down_payment NUMERIC(12,2);
    CREATE UNIQUE INDEX IF NOT EXISTS booking_payment_reference_unique ON table_bookings(LOWER(payment_reference)) WHERE bundle_id IS NULL AND payment_reference IS NOT NULL;
    CREATE TABLE IF NOT EXISTS booking_sms (booking_id INTEGER PRIMARY KEY REFERENCES table_bookings(id),phone TEXT NOT NULL,message TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'PENDING',provider_id TEXT,created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,sent_at TIMESTAMPTZ);`);
  await db.exec(`ALTER TABLE booking_sms ADD COLUMN IF NOT EXISTS segments JSONB;
    ALTER TABLE booking_sms ADD COLUMN IF NOT EXISTS segments_sent INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE booking_sms ADD COLUMN IF NOT EXISTS sms_provider TEXT;
    ALTER TABLE booking_sms ADD COLUMN IF NOT EXISTS last_error TEXT;`);
  await db.exec(`ALTER TABLE table_bookings ADD COLUMN IF NOT EXISTS arrival_time TEXT CHECK (arrival_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');
    ALTER TABLE table_bookings ADD COLUMN IF NOT EXISTS reserved_seats INTEGER CHECK (reserved_seats >= 0);
    WITH allocations AS (
      SELECT b.id,LEAST(t.capacity,GREATEST(0,b.guests-COALESCE(SUM(t.capacity) OVER (
        PARTITION BY COALESCE(b.bundle_id,b.id) ORDER BY b.id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING),0)))::integer AS seats
      FROM table_bookings b JOIN dining_tables t ON t.id=b.table_id)
    UPDATE table_bookings b SET reserved_seats=a.seats FROM allocations a WHERE b.id=a.id AND b.reserved_seats IS NULL;
    ALTER TABLE table_bookings ALTER COLUMN reserved_seats SET NOT NULL;
    DROP INDEX IF EXISTS table_booking_active_slot;
    CREATE INDEX IF NOT EXISTS table_booking_active_seats ON table_bookings(table_id,service_date,service) WHERE status IN ('BOOKED','SEATED');`);
}

async function seed(db) {
  for (let i = 1; i <= 6; i++) {
    await db.prepare("INSERT INTO dining_tables(name,capacity,kind) VALUES (?,8,'LONG') ON CONFLICT(name) DO NOTHING").run(`Long table ${i}`);
    await db.prepare("INSERT INTO dining_tables(name,capacity,kind) VALUES (?,4,'STANDARD') ON CONFLICT(name) DO NOTHING").run(`Table ${i}`);
  }
  for (const size of [15,25]) await db.prepare("INSERT INTO dining_tables(name,capacity,kind) VALUES (?,?,'ROOM') ON CONFLICT(name) DO NOTHING").run(`Air-conditioned room · ${size} guests`,size);
}

const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
function slot(date, service) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10) !== date) fail('Choose a valid booking date.');
  if (!['LUNCH','DINNER'].includes(service)) fail('Choose lunch or dinner.');
  return { date, service };
}
function today() { return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()); }

async function list(db, date, service, staff = false) {
  slot(date,service);
  await require('./booking-payment').expire(db);
  const tables=await db.prepare(`SELECT t.id,t.name,t.capacity,t.kind,COALESCE(SUM(b.reserved_seats),0)::integer AS reserved_seats,
    GREATEST(0,t.capacity-COALESCE(SUM(b.reserved_seats),0))::integer AS available_seats,
    CASE WHEN COALESCE(SUM(b.reserved_seats),0)<t.capacity THEN 'AVAILABLE'
      WHEN BOOL_OR(b.status='SEATED') THEN 'SEATED' WHEN BOOL_OR(b.payment_state='AWAITING') THEN 'HELD'
      WHEN BOOL_OR(b.payment_state='SUBMITTED') THEN 'REVIEW' ELSE 'BOOKED' END AS status
    FROM dining_tables t LEFT JOIN table_bookings b ON b.table_id=t.id AND b.service_date=?::date AND b.service=? AND b.status IN ('BOOKED','SEATED')
    GROUP BY t.id ORDER BY CASE t.kind WHEN 'LONG' THEN 0 WHEN 'STANDARD' THEN 1 ELSE 2 END,t.id`).all(date,service);
  if(staff) {
    const bookings=await db.prepare(`SELECT b.table_id,COALESCE(b.bundle_id,b.id) AS booking_id,COALESCE(parent.reference,b.reference) AS reference,
      b.customer_name,b.phone,b.guests,b.reserved_seats,b.arrival_time,b.created_at,
      CASE WHEN b.payment_state='AWAITING' THEN 'HELD' WHEN b.payment_state='SUBMITTED' THEN 'REVIEW' ELSE b.status END AS status,
      (SELECT COUNT(*) FROM table_bookings m WHERE m.id=COALESCE(b.bundle_id,b.id) OR m.bundle_id=COALESCE(b.bundle_id,b.id)) AS bundle_size
      FROM table_bookings b LEFT JOIN table_bookings parent ON parent.id=b.bundle_id
      WHERE b.service_date=?::date AND b.service=? AND b.status IN ('BOOKED','SEATED') ORDER BY b.arrival_time NULLS LAST,b.id`).all(date,service);
    for(const table of tables)table.bookings=bookings.filter(b=>b.table_id===table.id);
  }
  return {tables,depositPercentage:(await require('./booking-calendar').schedule(db)).depositPercentage};
}

async function book(db, body) {
  if (!body || typeof body !== 'object') fail('Booking details are required.');
  const { date,service } = slot(body.date,body.service);
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const phone = typeof body.phone === 'string' ? body.phone.trim() : '';
  const arrivalTime=body.arrivalTime;
  if(typeof arrivalTime!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(arrivalTime))fail('Choose your arrival time.');
  const paymentMethod=body.paymentMethod ?? null;
  if(!['GCASH','CARD','GIFT_COUPON'].includes(paymentMethod))fail('Choose GCash, Card, or Gift Coupon.');
  const bundle = body.bundle === true;
  const tableId = bundle ? 0 : Number(body.tableId), guests = Number(body.guests);
  if (!name || name.length > 100 || /[\u0000-\u001f]/.test(name)) fail('Enter a name up to 100 characters.');
  if (!/^[+\d\s().-]{7,30}$/.test(phone) || !/^\d{7,15}$/.test(phone.replace(/\D/g,''))) fail('Enter a valid phone number with 7–15 digits.');
  if ((!bundle && (!Number.isSafeInteger(tableId) || tableId <= 0)) || !Number.isInteger(guests) || guests < (bundle?26:1) || guests>112) fail('Choose a table and valid guest count (bundle: 26–112 guests).');
  if(guests>=4)require('./booking-sms').normalizePhone(phone);
  if (typeof body.key !== 'string' || !/^[a-f0-9-]{36}$/i.test(body.key)) fail('A valid booking submission key is required.');
  const fingerprint = createHash('sha256').update(JSON.stringify([date,service,name,phone,tableId,guests,arrivalTime,...(paymentMethod?[paymentMethod]:[])])).digest('hex');
  await require('./booking-payment').expire(db);
  const previous = await db.prepare('SELECT reference,fingerprint,payment_state,hold_expires_at,status FROM table_bookings WHERE submission_key=?').get(body.key);
  if (previous) {
    if (previous.fingerprint !== fingerprint) fail('This submission was already used for a different booking.',409);
    return { reference:previous.reference,paymentState:previous.payment_state,expiresAt:previous.hold_expires_at,status:previous.status };
  }
  if (date < today()) fail('Choose today or a future date.');
  await require('./booking-calendar').validateVisit(db,date,service,arrivalTime);
  // Every creation runs in a transaction; lock capacities before counting seats across server processes.
  await db.prepare('SELECT id FROM dining_tables ORDER BY id FOR UPDATE').all();
  const available=(await list(db,date,service)).tables;
  let allocation;
  if (bundle) {
    const earliest = new Date(today()+'T00:00:00Z');earliest.setUTCDate(earliest.getUTCDate()+3);
    if (date < earliest.toISOString().slice(0,10)) fail('Bundle bookings require at least 3 days’ advance notice.');
    allocation = planTableBundle(available,guests);
    if (!allocation.length) fail('Not enough available tables or rooms for this group. Choose another date or service.',409);
  } else {
    const table = available.find(t=>t.id===tableId);
    if (!table) fail('Table not found.',404);
    if (guests > table.capacity) fail(`This table accommodates up to ${table.capacity} guests.`);
    if(guests>table.available_seats)fail(`Only ${table.available_seats} seats remain at this table. Refresh availability or choose another table.`,409);
    allocation=[table];
  }
  const config=await require('./booking-calendar').schedule(db);
  const pricing=require('./booking-payment').price(date,guests,config.depositPercentage);
  const paymentState=pricing.downPayment>0?'AWAITING':'SUBMITTED';
  const expiresAt=pricing.downPayment>0?(await db.prepare("SELECT CURRENT_TIMESTAMP + INTERVAL '30 minutes' AS deadline").get()).deadline:null;
  const reference = await require('./booking-reference').bookingReference(db);
  let parentId,remaining=guests;
  for (const [index,table] of allocation.entries()) {
    const seats=Math.min(remaining,table.available_seats);remaining-=seats;
    const result = await db.prepare(`INSERT INTO table_bookings(reference,table_id,service_date,service,customer_name,phone,guests,submission_key,fingerprint,bundle_id,payment_state,hold_expires_at,price_per_guest,booking_total,down_payment,arrival_time,reserved_seats,payment_method,payment_amount,payment_submitted_at)
      VALUES (?,?,?::date,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING RETURNING id`).get(index?reference+'-'+index:reference,table.id,date,service,name,phone,guests,index?randomUUID():body.key,fingerprint,parentId||null,paymentState,expiresAt,pricing.pricePerGuest,pricing.total,pricing.downPayment,arrivalTime,seats,paymentMethod,pricing.downPayment>0?null:0,pricing.downPayment>0?null:new Date().toISOString());
    if (!result) fail('This table has just been booked. Refresh availability and choose another table.',409);
    parentId ||= result.id;
  }
  return {reference,paymentState,expiresAt,status:'BOOKED'};
}

async function change(db, id, status) {
  await require('./booking-payment').expire(db);
  const booking = await db.prepare('SELECT COALESCE(bundle_id,id) AS id FROM table_bookings WHERE id=?').get(id);
  if (!booking) fail('Booking not found.',404);
  id = booking.id;
  const from = { SEATED:'BOOKED', COMPLETED:'SEATED', CANCELLED:'BOOKED' }[status];
  if (!from) fail('Choose a valid booking action.');
  const row = await db.prepare(`UPDATE table_bookings SET status=?,updated_at=CURRENT_TIMESTAMP
    WHERE (id=? OR bundle_id=?) AND status=? ${status !== 'CANCELLED' ? "AND payment_state IN ('NONE','CONFIRMED') AND service_date=(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Manila')::date" : ''} RETURNING reference,status`).get(status,id,id,from);
  if (!row) fail('This booking has changed or is not for today. Refresh and try again.',409);
  return row;
}

module.exports = { install, seed, list, book, change };
