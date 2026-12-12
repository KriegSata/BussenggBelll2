const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { db, now } = require("./db");
const { ready } = require("./database/migrate");
const { createBackup, listBackups, stageRestoreBackup } = require("../scripts/backup");

const { RAW_FOOD, GROCERY, buckets, tracksStock, isFoodIngredient, trackedSql } = require("./inventory");

const { listInventory, changeInventory } = require("./inventory-management");
const { listPeople, changePerson, listActivityPeople } = require('./people');
const { listTakeout, changeTakeout, recordTakeout } = require('./takeout');
const { listKitchenSupplies, changeKitchenSupply, changeKitchenSupplyBatch } = require('./kitchen-supplies');

const PORT = Number(process.env.PORT || 3000);
const root = path.join(__dirname, "..");
const staticRoot = fs.existsSync(path.join(root, "dist")) ? path.join(root, "dist") : path.join(root, "public");
const { listCookedBatches, displayCookedBatch } = require('./cooked-batches');
const { appendRevision, ensureBaseline, historyFor } = require('./eod-history');
const { eligibleSpoilage, linkedSpoilage } = require('./eod-spoilage');
const PAYMENT_ALLOWANCE_RATE = 0.05;
const PAYABLE_PURCHASE_STATUSES = ['APPROVED', 'PENDING_PAYMENT', 'PARTIAL'];

const { reportRange, reportDate, reportTotals } = require('./reporting');
const { exportStock } = require('./export-stock');

const replenishment = require('./replenishment');
const paymentDocuments = require('./payment-documents');
const {payableQuantity,receivedPaymentCap}=require('./payable-quantity');
const itemCosts = require('./item-costs');
const roleNames = {
  OWNER: "Owner / SuperAdmin",
  MANAGER: "Manager / Admin",
  ACCOUNTANT: "Accountant",
  KITCHEN: "Kitchen",
  WAITER: "Waiter",
  ONLINE_MARKETING: "Online Marketing"
};

async function json(res, status, body) {
  if (res.submission && status < 300) {
    await db.prepare("INSERT INTO saved_submissions (key, fingerprint, status, response) VALUES (?, ?, ?, ?)")
      .run(res.submission.key, res.submission.fingerprint, status, JSON.stringify(body));
    await db.exec("COMMIT");
  } else if (res.submission) {
    await db.exec("ROLLBACK");
  }
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}

function text(res, status, body, type = "text/plain; charset=utf-8") {
  res.writeHead(status, { "content-type": type });
  res.end(body);
}

function parseJson(req) {
  if (req.parsedBody) return Promise.resolve(req.parsedBody);
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 2_000_000) req.destroy();
    });
    req.on("end", () => {
      if (!body) return resolve({});
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(new Error("Request body must be valid JSON."));
      }
    });
    req.on("error", reject);
  });
}

async function getUser(req) {
  const id = req.headers["x-user-id"] || "owner-1";
  return await db.prepare("SELECT id, name, role, station FROM users WHERE id = ?").get(id);
}

async function requireUser(req, res, allowedRoles = []) {
  const user = await getUser(req);
  if (!user) {
    await json(res, 401, { error: "Sign-in required." });
    return null;
  }
  if (allowedRoles.length && !allowedRoles.includes(user.role)) {
    await json(res, 403, { error: `This action is not available to ${roleNames[user.role]}.` });
    return null;
  }
  return user;
}

async function audit(user, action, entityType, entityId, details = {}) {
  await db.prepare(`
    INSERT INTO audit_log (actor_id, action, entity_type, entity_id, details_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(user.id, action, entityType, String(entityId), JSON.stringify(details), now());
}

async function recordKitchenHandoff(db, user, stockItemId, service, createdAt, receipt, force = false) {
  if (!force && !['KITCHEN', 'WAITER'].includes(user.role)) return null;
  const date = (await db.prepare("SELECT (?::timestamptz AT TIME ZONE 'Asia/Manila')::date AS date").get(createdAt)).date;
  const totals = await db.prepare(`
    SELECT COALESCE(SUM(CASE WHEN u.role = 'KITCHEN' THEN s.kilos ELSE 0 END), 0) AS released,
      COALESCE(SUM(CASE WHEN u.role = 'WAITER' THEN s.kilos ELSE 0 END), 0) AS received
    FROM service_logs s JOIN users u ON u.id = s.actor_id
    WHERE s.kind = 'REFILL' AND s.stock_item_id = ? AND s.service IS NOT DISTINCT FROM ?
      AND (s.created_at AT TIME ZONE 'Asia/Manila')::date = ?::date AND u.role IN ('KITCHEN', 'WAITER')
      AND NOT EXISTS (SELECT 1 FROM custody_receipts c JOIN reversals r ON r.receipt_id = c.id
        WHERE c.source_type = 'SERVICE_LOG' AND c.source_reference = 'SERVICE-' || s.id)
  `).get(stockItemId, service, date);
  const released = Number(totals.released), received = Number(totals.received);
  const discrepancy = Number((released - received).toFixed(3));
  await db.prepare(`INSERT INTO kitchen_handoff_reconciliations
    (report_date, service, stock_item_id, released_kilos, received_kilos, discrepancy_kilos, trigger_receipt_id, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(date, service, stockItemId, released, received, discrepancy, receipt.id, now());
  const condition = `Kitchen released ${released} kg; Waiter received ${received} kg; discrepancy ${discrepancy} kg.`;
  await db.prepare("UPDATE custody_receipts SET condition = ? WHERE id = ?").run(condition, receipt.id);
  receipt.condition = condition;
  if (discrepancy !== 0) await audit(user, 'KITCHEN_WAITER_HANDOFF_DISCREPANCY', 'stock_item', stockItemId, {
    reportDate: date, service, releasedKilos: released, receivedKilos: received, discrepancyKilos: discrepancy,
    triggerReceipt: receipt.receipt_number
  });
  return { date, service, stockItemId, releasedKilos: released, receivedKilos: received, discrepancyKilos: discrepancy };
}

function nextReference(prefix) {
  return `${prefix}-${new Date().toISOString().slice(0, 10).replaceAll("-", "")}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
}

function safeItems(items) {
  if (!Array.isArray(items) || !items.length) throw new Error("At least one item is required.");
  return items.map((item) => {
    const stockItemId = Number(item.stockItemId);
    const kilos = Number(item.kilos);
    const estimatedPrice = Number(item.estimatedPrice || 0);
    if (!Number.isInteger(stockItemId) || !Number.isFinite(kilos) || kilos <= 0) {
      throw new Error("Each item needs a valid stock item and positive kilos.");
    }
    if (!Number.isFinite(estimatedPrice) || estimatedPrice < 0) throw new Error("Each item needs a valid estimated price.");
    return { stockItemId, kilos, estimatedPrice };
  });
}

async function createCustodyReceipt(user, input) {
  const items = input.items || [];
  const kilos = Number(input.kilos || items.reduce((sum, item) => sum + Number(item.kilos || 0), 0));
  const receiptNumber = nextReference("ACK");
  const result = await db.prepare(`
    INSERT INTO custody_receipts
      (receipt_number, source_type, source_reference, action, actor_id, actor_role,
       station, device_id, items_json, kilos, condition, photo_path, correction_of, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    receiptNumber,
    input.sourceType || "HANDOFF",
    input.sourceReference || "UNREFERENCED",
    input.action || "ACKNOWLEDGED",
    user.id,
    user.role,
    user.station,
    input.deviceId || "browser-station",
    JSON.stringify(items),
    kilos,
    input.condition || null,
    input.photoPath || null,
    input.correctionOf ? Number(input.correctionOf) : null,
    now()
  );
  await audit(user, "CUSTODY_ACKNOWLEDGED", "custody_receipt", result.lastInsertRowid, {
    receiptNumber,
    sourceReference: input.sourceReference,
    action: input.action,
    kilos
  });
  return await db.prepare("SELECT * FROM custody_receipts WHERE id = ?").get(result.lastInsertRowid);
}

async function createAlert(type, message, role, sourceReference, user) {
  const existing = await db.prepare(`
    SELECT id FROM alerts
    WHERE type = ? AND source_reference IS NOT DISTINCT FROM ? AND status = 'OPEN'
  `).get(type, sourceReference || null);
  if (existing) return existing.id;
  const result = await db.prepare(`
    INSERT INTO alerts (type, message, target_role, source_reference, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(type, message, role, sourceReference || null, now());
  await audit(user || { id: "owner-1" }, "ALERT_CREATED", "alert", result.lastInsertRowid, { type, message });
  notifyTelegram(type, message);
  return result.lastInsertRowid;
}

function notifyTelegram(type, message) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) return;
  fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text: `[${type}] ${message}` })
  }).catch((error) => console.error("Telegram notification failed:", error.message));
}

async function listBootstrap() {
  return {
    buckets,
    users: await db.prepare("SELECT id, name, role, station FROM users ORDER BY CASE role WHEN 'OWNER' THEN 1 WHEN 'MANAGER' THEN 2 WHEN 'ACCOUNTANT' THEN 3 WHEN 'KITCHEN' THEN 4 ELSE 5 END").all(),
    settings: Object.fromEntries((await db.prepare("SELECT key, value FROM settings").all()).map((row) => [row.key, row.value])),
    suppliers: await db.prepare(`SELECT id, name, source_type AS "sourceType" FROM suppliers WHERE active = 1 ORDER BY name`).all(),
    items: await listInventory(db),
    dishes: (await listInventory(db, false, true)).filter(item => item.itemType === 'DISH')
  };
}

async function dashboard() {
  const totals = await db.prepare(`
    SELECT
      COALESCE(SUM(on_hand), 0) AS "onHand",
      COALESCE(SUM(reserved), 0) AS reserved,
      COALESCE(SUM(freezer), 0) AS freezer
    FROM stock_items WHERE item_type = 'RAW' AND ${trackedSql()} AND NOT EXISTS (SELECT 1 FROM inventory_preferences WHERE stock_item_id = stock_items.id AND removed = 1)
  `).get();
  totals.freezer += (await db.prepare("SELECT COALESCE(SUM(freezer_kilos), 0) AS kilos FROM batches b WHERE dish_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM custody_receipts c JOIN reversals r ON r.receipt_id = c.id WHERE c.source_type = 'BATCH' AND c.source_reference = b.reference)").get()).kilos;
  const cooked = (await db.prepare("SELECT COALESCE(SUM(cooked_kilos), 0) AS kilos FROM batches b WHERE (created_at AT TIME ZONE 'Asia/Manila')::date = (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Manila')::date AND NOT EXISTS (SELECT 1 FROM custody_receipts c JOIN reversals r ON r.receipt_id = c.id WHERE c.source_type = 'BATCH' AND c.source_reference = b.reference)").get()).kilos;
  const waste = (await db.prepare("SELECT COALESCE(SUM(kilos), 0) AS kilos FROM service_logs s WHERE kind = 'LEFTOVER' AND decision = 'DISCARD' AND (created_at AT TIME ZONE 'Asia/Manila')::date = (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Manila')::date AND NOT EXISTS (SELECT 1 FROM custody_receipts c JOIN reversals r ON r.receipt_id = c.id WHERE c.source_type = 'SERVICE_LOG' AND c.source_reference = 'SERVICE-' || s.id)").get()).kilos;
  return {
    ...totals,
    cooked,
    waste,
    openAlerts: (await db.prepare("SELECT COUNT(*) AS count FROM alerts WHERE status = 'OPEN'").get()).count,
    pendingRequests: (await db.prepare("SELECT COUNT(*) AS count FROM requests WHERE status IN ('DRAFT', 'PENDING_FULFILLMENT')").get()).count,
    pendingApprovals: (await db.prepare("SELECT COUNT(*) AS count FROM purchase_requests WHERE status = 'PENDING_APPROVAL'").get()).count,
    awaitingApprovals: (await db.prepare(`SELECT
      (SELECT COUNT(*) FROM requests WHERE status = 'DRAFT')
      + (SELECT COUNT(*) FROM purchase_requests WHERE status = 'PENDING_APPROVAL')
      + (SELECT COUNT(*) FROM payments WHERE status = 'PENDING_APPROVAL')
      + (SELECT COUNT(*) FROM approvals WHERE status = 'Pending') AS count`).get()).count,
    recentCustody: await db.prepare(`
      SELECT c.*, u.name AS actor_name
      FROM custody_receipts c JOIN users u ON u.id = c.actor_id
      ORDER BY c.id DESC LIMIT 8
    `).all()
  };
}

async function route(req, res) {
  await ready;
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const pathname = url.pathname;
  if (pathname === "/api/health") return await json(res, 200, { ok: true, service: "tong-seafood-buffet" });
  if (!pathname.startsWith("/api/")) return serveStatic(req, res, pathname);

  try {
    if (pathname.startsWith('/api/public/booking-payment/') || pathname === '/api/booking-payments' || /^\/api\/booking-payments\/\d+(\/sms)?$/.test(pathname)) {
      const payment=require('./booking-payment');
      const publicAction=pathname.startsWith('/api/public/booking-payment/');
      let user;
      if(!publicAction) {
        if(!req.headers['x-user-id'])return await json(res,401,{error:'Staff access required.'});
        user=await requireUser(req,res,['ACCOUNTANT']);if(!user)return;
      }
      try {
        if(req.method==='GET'&&pathname==='/api/booking-payments')return await json(res,200,await payment.inbox(db));
        if(req.method!=='POST')return await json(res,405,{error:'Method not allowed.'});
        const body=await parseJson(req);
        await db.exec('BEGIN');
        let result;
        if(publicAction) {
          const action=pathname.split('/').pop();
          if(!['status','submit'].includes(action)){await db.exec('ROLLBACK');return await json(res,404,{error:'API route not found.'});}
          result=await payment[action](db,body);
        } else {
          const id=Number(pathname.split('/')[3]);
          if(pathname.endsWith('/sms'))result=await require('./booking-sms').retry(db,id,body);
          else {
            result=await payment.review(db,id,body,user);
            if(result.changed)await audit(user,'BOOKING_PAYMENT_'+result.paymentState,'table_booking',id,{reference:result.reference});
          }
          if(pathname.endsWith('/sms')||result.paymentState==='CONFIRMED')res.once('finish',()=>{db.withSession(false,()=>require('./booking-sms').dispatch(db,id)).catch(()=>{});});
        }
        await db.exec('COMMIT');
        return await json(res,200,result);
      } catch(error) {
        await db.exec('ROLLBACK');
        if(!error.status)throw error;
        return await json(res,error.status,{error:error.message});
      }
    }
    if (pathname === '/api/booking-schedule') {
      if(!req.headers['x-user-id'])return await json(res,401,{error:'Staff access required.'});
      const user=await requireUser(req,res,['OWNER','MANAGER']);if(!user)return;
      const schedule=require('./booking-calendar');
      if(req.method==='GET')return await json(res,200,await schedule.schedule(db));
      if(req.method!=='POST')return await json(res,405,{error:'Method not allowed.'});
      try{await db.exec('BEGIN');const result=await schedule.save(db,await parseJson(req));await audit(user,'BOOKING_SCHEDULE_UPDATED','booking_settings',1,{revision:result.revision});await db.exec('COMMIT');return await json(res,200,result);}
      catch(error){await db.exec('ROLLBACK');if(!error.status)throw error;return await json(res,error.status,{error:error.message});}
    }
    if (pathname === '/api/public/booking-calendar') {
      if(req.method!=='GET')return await json(res,405,{error:'Method not allowed.'});
      try {return await json(res,200,await require('./booking-calendar').calendar(db,url.searchParams.get('month'),url.searchParams.get('service')));}
      catch(error){if(!error.status)throw error;return await json(res,error.status,{error:error.message});}
    }
    if (pathname === '/api/public/table-bookings' || pathname === '/api/table-bookings' || /^\/api\/table-bookings\/\d+$/.test(pathname)) {
      const booking = require('./table-bookings');
      const isPublic = pathname === '/api/public/table-bookings';
      let user;
      if (!isPublic) {
        if (!req.headers['x-user-id']) return await json(res,401,{error:'Choose a staff station to view booking details.'});
        user = await requireUser(req,res,['WAITER','MANAGER','OWNER']);
        if (!user) return;
      }
      try {
        if (req.method === 'GET' && !/\/\d+$/.test(pathname)) return await json(res,200,await booking.list(db,url.searchParams.get('date'),url.searchParams.get('service'),!isPublic));
        if (req.method === 'POST') {
          const body = await parseJson(req);
          if (isPublic || pathname === '/api/table-bookings') {
            await db.exec('BEGIN');
            const result = await booking.book(db,body);
            await db.exec('COMMIT');
            return await json(res,201,result);
          }
          await db.exec('BEGIN');
          const result = await booking.change(db,Number(pathname.split('/').pop()),body?.status);
          await audit(user,'TABLE_BOOKING_'+result.status,'table_booking',pathname.split('/').pop(),{reference:result.reference});
          await db.exec('COMMIT');
          return await json(res,200,result);
        }
        return await json(res,405,{error:'Method not allowed.'});
      } catch (error) {
        await db.exec('ROLLBACK');
        if (!error.status) throw error;
        return await json(res,error.status,{error:error.message});
      }
    }
    const currentActor = await getUser(req);
    if (currentActor?.role === 'ONLINE_MARKETING' && !(req.method === 'GET' && ['/api/bootstrap', '/api/takeout', '/api/exports/stock'].includes(pathname))) return await json(res, 403, { error: 'Online Marketing can view takeout availability only.' });
    if (req.method === "POST") {
      req.parsedBody = await parseJson(req);
      const key = req.headers["idempotency-key"];
      if (key) {
        if (key.length > 100) return await json(res, 400, { error: "Invalid submission key." });
        const fingerprintInput = JSON.stringify([(await getUser(req))?.id, pathname, req.parsedBody]);
        // Account payloads contain passwords: persist a digest, never the raw payload.
        const fingerprint = pathname === '/api/people' ? crypto.createHash('sha256').update(fingerprintInput).digest('hex') : fingerprintInput;
        const previous = await db.prepare("SELECT * FROM saved_submissions WHERE key = ?").get(key);
        if (previous) {
          if (previous.fingerprint !== fingerprint && !(pathname === '/api/people' && previous.fingerprint === fingerprintInput)) return await json(res, 409, { error: "Submission key already used for another entry." });
          return await json(res, previous.status, JSON.parse(previous.response));
        }
        await db.exec("BEGIN");
        res.submission = { key, fingerprint };
      }
    } else if (['PUT', 'PATCH'].includes(req.method)) {
      // Read JSON request bodies for update routes too; previously only POST
      // requests populated req.parsedBody, leaving PUT payloads undefined.
      req.parsedBody = await parseJson(req);
    }
    const priceReview = pathname.match(/^\/api\/price-change\/(\d+)\/(approve|decline)$/);
    if (req.method === 'POST' && (pathname === '/api/payments/request-price-approval' || priceReview)) {
      const user = await requireUser(req,res,priceReview ? ['OWNER'] : ['ACCOUNTANT']);
      if (!user) return;
      await db.exec(res.submission ? 'SAVEPOINT operation' : 'BEGIN');
      try {
        const prices = require('./payment-price-approvals');
        const result = priceReview
          ? await prices.reviewPriceApproval(db,user,Number(priceReview[1]),priceReview[2],audit,now)
          : await prices.requestPriceApproval(db,user,req.parsedBody,audit,now);
        await db.exec(res.submission ? 'RELEASE operation' : 'COMMIT');
        return await json(res,priceReview ? 200 : 201,result);
      } catch(error) {
        await db.exec(res.submission ? 'ROLLBACK TO operation; RELEASE operation' : 'ROLLBACK');
        return await json(res,error.status || 400,{error:error.message});
      }
    }
    if (req.method === 'GET' && pathname === '/api/approvals/price-changes') {
      const user = await requireUser(req,res,['OWNER','MANAGER']);
      if (!user) return;
      let approvals = [];
      try {
        approvals = await db.prepare(`SELECT a.*,p.reference AS invoice_reference,s.name AS supplier_name,u.name AS requested_by_name
          FROM approvals a JOIN purchase_requests p ON p.id=a.invoice_id LEFT JOIN suppliers s ON s.id=p.supplier_id JOIN users u ON u.id=a.requested_by
          WHERE a.status='Pending' ORDER BY a.created_at DESC,a.id DESC`).all();
      } catch (error) {
        console.error('Could not load price-change approvals:', error.message);
      }
      return await json(res,200,{approvals});
    }
    if (pathname === '/api/takeout' && req.method === 'GET') {
      const user = await requireUser(req, res);
      if (!user) return;
      const manage = url.searchParams.get('manage') === '1';
      const kitchen = url.searchParams.get('kitchen') === '1';
      if (manage && !['OWNER', 'MANAGER'].includes(user.role)) return await json(res, 403, { error: 'Only Owner and Manager can manage the takeout catalog.' });
      if (kitchen && !['OWNER', 'MANAGER', 'KITCHEN'].includes(user.role)) return await json(res, 403, { error: 'Kitchen access is required.' });
      return await json(res, 200, { items: await listTakeout(db, { manage, kitchen }) });
    }
    if (['/api/takeout/manage', '/api/takeout/record'].includes(pathname) && req.method === 'POST') {
      const user = await requireUser(req, res, pathname.endsWith('/manage') ? ['OWNER', 'MANAGER'] : ['OWNER', 'MANAGER', 'KITCHEN']);
      if (!user) return;
      await db.exec(res.submission ? 'SAVEPOINT operation' : 'BEGIN');
      try {
        const result = pathname.endsWith('/manage') ? await changeTakeout(db, user, req.parsedBody, audit, now) : await recordTakeout(db, user, req.parsedBody, audit, now, createCustodyReceipt);
        if (pathname === '/api/takeout/record' && req.parsedBody.action === 'PREPARE') await replenishment.propose(db,Number(req.parsedBody.rawStockItemId),user,audit);
        await db.exec(res.submission ? 'RELEASE operation' : 'COMMIT');
        return await json(res, 200, result);
      } catch (error) {
        await db.exec(res.submission ? 'ROLLBACK TO operation; RELEASE operation' : 'ROLLBACK');
        return await json(res, error.code === '23505' ? 409 : error.status || 400, { error: error.code === '23505' ? 'That takeout food already exists. Edit or restore it instead.' : error.message });
      }
    }
    if (pathname === '/api/people' && ['GET', 'POST'].includes(req.method)) {
      const actor = await requireUser(req, res, ['OWNER', 'MANAGER']);
      if (!actor) return;
      if (req.method === 'GET') return await json(res, 200, await listPeople(db, actor));
      await db.exec(res.submission ? 'SAVEPOINT operation' : 'BEGIN');
      try {
        const result = await changePerson(db, actor, req.parsedBody, audit, now);
        await db.exec(res.submission ? 'RELEASE operation' : 'COMMIT');
        return await json(res, req.parsedBody.action === 'add' ? 201 : 200, result);
      } catch (error) {
        await db.exec(res.submission ? 'ROLLBACK TO operation; RELEASE operation' : 'ROLLBACK');
        return await json(res, error.status || 400, { error: error.message });
      }
    }
    const undo = pathname.match(/^\/api\/custody\/(\d+)\/undo$/);
    if (req.method === "POST" && undo) {
      const user = await requireUser(req, res);
      if (!user) return;
      const original = await db.prepare("SELECT * FROM custody_receipts WHERE id = ?").get(Number(undo[1]));
      if (!original) return await json(res, 404, { error: "Receipt not found." });
      if (!await db.prepare("SELECT 1 FROM reversible_entries WHERE receipt_id = ?").get(original.id)) return await json(res, 409, { error: "This receipt has no reversible transaction. Add a correction note instead." });
      if (original.actor_id !== user.id && !["OWNER", "MANAGER"].includes(user.role)) return await json(res, 403, { error: "Switch to the station that recorded this entry." });
      if (!["DELIVERY", "BATCH", "SERVICE_LOG"].includes(original.source_type) || original.correction_of || original.action === "CORRECTION") return await json(res, 409, { error: "This receipt cannot be undone. Record a correction note instead." });
      if (await db.prepare("SELECT 1 FROM reversals WHERE receipt_id = ?").get(original.id)) return await json(res, 409, { error: "This entry has already been undone." });
      // Conservatively refuse inventory reversal after any later handoff or stock reservation.
      if (original.source_type !== "SERVICE_LOG" && (
        await db.prepare("SELECT 1 FROM custody_receipts WHERE id > ? LIMIT 1").get(original.id) ||
        await db.prepare("SELECT 1 FROM audit_log WHERE action IN ('REQUEST_RESERVED', 'INVENTORY_ADJUSTED') AND created_at >= ? LIMIT 1").get(original.created_at)
      )) return await json(res, 409, { error: "Later activity may depend on this stock. Record a correction note and ask inventory staff to reconcile it." });
      await db.exec(res.submission ? "SAVEPOINT operation" : "BEGIN");
      try {
        const items = JSON.parse(original.items_json);
        if (original.source_type === "DELIVERY") {
          for (const item of items) {
            const stock = await db.prepare("SELECT * FROM stock_items WHERE id = ?").get(item.stockItemId);
            if (!tracksStock(stock.name)) continue;
            if (stock.on_hand - stock.reserved < item.acceptedKilos) throw new Error("Available stock is insufficient for reversal.");
            await db.prepare("UPDATE stock_items SET on_hand = on_hand - ? WHERE id = ?").run(item.acceptedKilos, item.stockItemId);
            await db.prepare("INSERT INTO inventory_ledger (stock_item_id, action, kilos, reference, actor_id, created_at) VALUES (?, 'RECEIPT_REVERSED', ?, ?, ?, ?)").run(item.stockItemId, -item.acceptedKilos, original.source_reference, user.id, now());
          }
          await db.prepare("UPDATE deliveries SET status = 'REVERSED' WHERE reference = ?").run(original.source_reference);
          await db.prepare("UPDATE alerts SET status = 'ACKNOWLEDGED', acknowledged_by = ?, acknowledged_at = ? WHERE source_reference = ? AND status = 'OPEN'").run(user.id, now(), original.source_reference);
        }
        if (original.source_type === "BATCH") {
          for (const item of items) {
            const stock = await db.prepare("SELECT * FROM stock_items WHERE id = ?").get(item.stockItemId);
            if (!tracksStock(stock.name)) continue;
            const freezerKilos = item.dishId ? 0 : item.freezerKilos;
            if (stock.freezer < freezerKilos) throw new Error("Freezer stock is insufficient for reversal.");
            await db.prepare("UPDATE stock_items SET on_hand = on_hand + ?, freezer = freezer - ? WHERE id = ?").run(item.rawKilos, freezerKilos, item.stockItemId);
          }
        }
        await db.prepare("INSERT INTO reversals (receipt_id, created_at) VALUES (?, ?)").run(original.id, now());
        for (const item of items) if(item.stockItemId) await replenishment.propose(db,Number(item.stockItemId),user,audit);
        const receipt = await createCustodyReceipt(user, { sourceType: original.source_type, sourceReference: original.source_reference, action: "REVERSED", correctionOf: original.id, kilos: original.kilos, items, deviceId: req.parsedBody.deviceId, condition: "Entry undone; original receipt retained" });
        if (original.source_type === "SERVICE_LOG" && original.action === "REFILL") {
          const handoffLog = await db.prepare("SELECT stock_item_id, service, created_at FROM service_logs WHERE id = ?").get(Number(original.source_reference.replace("SERVICE-", "")));
          if (handoffLog) await recordKitchenHandoff(db, user, handoffLog.stock_item_id, handoffLog.service, handoffLog.created_at, receipt, true);
        }
        await audit(user, "ENTRY_REVERSED", "custody_receipt", original.id);
        await db.exec(res.submission ? "RELEASE operation" : "COMMIT");
        return await json(res, 200, { receipt });
      } catch (error) { await db.exec(res.submission ? "ROLLBACK TO operation; RELEASE operation" : "ROLLBACK"); return await json(res, 409, { error: error.message }); }
    }
    if (req.method === "GET" && pathname === "/api/bootstrap") {
      const user = await requireUser(req, res);
      if (!user) return;
      if (user.role === 'ONLINE_MARKETING') return await json(res, 200, { users: await db.prepare('SELECT id, name, role, station FROM users ORDER BY id').all(), currentUser: user, buckets: [], items: [], dishes: [], suppliers: [], settings: {} });
      return await json(res, 200, { ...await listBootstrap(), currentUser: user });
    }
    if (req.method === 'GET' && pathname === '/api/exports/stock') {
      const user = await requireUser(req, res);
      if (!user) return;
      const range = reportRange(url);
      const selected = [...new Set((url.searchParams.get('sections') || '').split(',').filter(Boolean))];
      try { return await json(res, 200, await exportStock(db, user, range, selected)); }
      catch (error) { if (error.status) return await json(res, error.status, { error: error.message }); throw error; }
    }
    if (req.method === "GET" && pathname === "/api/dashboard") {
      const user = await requireUser(req, res);
      if (!user) return;
      return await json(res, 200, await dashboard());
    }
    if (req.method === "GET" && pathname === "/api/inventory") {
      const user = await requireUser(req, res);
      if (!user) return;
      const data = await listBootstrap();
      return await json(res, 200, { items: data.items, dishes: data.dishes });
    }
    if (req.method === 'GET' && pathname === '/api/kitchen-supplies') {
      const user = await requireUser(req, res, ['KITCHEN', 'MANAGER', 'OWNER']);
      if (!user) return;
      return await json(res, 200, await listKitchenSupplies(db));
    }
    if (req.method === 'GET' && pathname === '/api/kitchen-movements') {
      const user = await requireUser(req, res, ['OWNER', 'MANAGER']);
      if (!user) return;
      try {
        const clauses = ["m.action IN ('ISSUE','RETURN')"];
        const values = [];
        const from = url.searchParams.get('from'), to = url.searchParams.get('to');
        const itemId = url.searchParams.get('itemId'), action = url.searchParams.get('action');
        if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) { values.push(from); clauses.push(`(m.created_at AT TIME ZONE 'Asia/Manila')::date >= ?::date`); }
        if (to && /^\d{4}-\d{2}-\d{2}$/.test(to)) { values.push(to); clauses.push(`(m.created_at AT TIME ZONE 'Asia/Manila')::date <= ?::date`); }
        if (itemId && /^\d+$/.test(itemId)) { values.push(Number(itemId)); clauses.push('m.supply_item_id = ?'); }
        if (['ISSUE','RETURN'].includes(action)) { values.push(action); clauses.push('m.action = ?'); }
        const movements = await db.prepare(`SELECT m.id, m.action, m.quantity, m.unit, m.note, m.created_at AS "createdAt",
            i.id AS "itemId", i.name AS "itemName", COALESCE(NULLIF(p.full_name, ''), u.name) AS "staffName"
          FROM kitchen_supply_movements m
          JOIN kitchen_supply_items i ON i.id = m.supply_item_id
          JOIN users u ON u.id = m.actor_id
          LEFT JOIN people_accounts p ON p.user_id = u.id
          WHERE ${clauses.join(' AND ')}
          ORDER BY m.created_at DESC, m.id DESC`).all(...values);
        return await json(res, 200, { movements });
      } catch (error) {
        console.error('Kitchen movement history query failed:', error.message);
        return await json(res, 500, { error: error.message });
      }
    }
    if (req.method === 'POST' && pathname === '/api/kitchen-supplies/manage') {
      const user = await requireUser(req, res, ['KITCHEN', 'MANAGER', 'OWNER']);
      if (!user) return;
      await db.exec(res.submission ? 'SAVEPOINT operation' : 'BEGIN');
      try {
        const result = await changeKitchenSupply(db, user, req.parsedBody, audit, now);
        await db.exec(res.submission ? 'RELEASE operation' : 'COMMIT');
        return await json(res, 200, result);
      } catch (error) {
        await db.exec(res.submission ? 'ROLLBACK TO operation; RELEASE operation' : 'ROLLBACK');
        return await json(res, error.code === '23505' ? 409 : error.status || 400, {
          error: error.code === '23505' ? 'That kitchen supply already exists.' : error.message
        });
      }
    }
    if (req.method === 'POST' && pathname === '/api/kitchen-supplies/batch') {
      const user = await requireUser(req, res, ['KITCHEN', 'MANAGER', 'OWNER']);
      if (!user) return;
      await db.exec(res.submission ? 'SAVEPOINT operation' : 'BEGIN');
      try {
        const result = await changeKitchenSupplyBatch(db, user, req.parsedBody, audit, now);
        await db.exec(res.submission ? 'RELEASE operation' : 'COMMIT');
        return await json(res, 200, result);
      } catch (error) {
        await db.exec(res.submission ? 'ROLLBACK TO operation; RELEASE operation' : 'ROLLBACK');
        return await json(res, error.code === '23505' ? 409 : error.status || 400, { error: error.message });
      }
    }
    if (req.method === 'POST' && pathname === '/api/kitchen-supplies/movement') {
      const user = await requireUser(req, res, ['KITCHEN', 'MANAGER', 'OWNER']);
      if (!user) return;
      const action = req.parsedBody.action === 'pull_out' ? 'ISSUE' : req.parsedBody.action === 'return' ? 'RETURN' : null;
      if (!action || req.parsedBody.supply_id === undefined) return await json(res, 400, { error: 'Choose Pull Out or Put Back and select a supply.' });
      const body = { ...req.parsedBody, action, itemId: req.parsedBody.supply_id };
      await db.exec(res.submission ? 'SAVEPOINT operation' : 'BEGIN');
      try {
        const result = await changeKitchenSupply(db, user, body, audit, now);
        await db.exec(res.submission ? 'RELEASE operation' : 'COMMIT');
        return await json(res, 200, result);
      } catch (error) {
        await db.exec(res.submission ? 'ROLLBACK TO operation; RELEASE operation' : 'ROLLBACK');
        return await json(res, error.code === '23505' ? 409 : error.status || 400, { error: error.message });
      }
    }
    if (req.method === 'GET' && pathname === '/api/dishes') {
      const user = await requireUser(req, res);
      if (!user) return;
      return await json(res, 200, { dishes: (await listBootstrap()).dishes });
    }
    if (pathname === "/api/inventory/manage" && ["GET", "POST"].includes(req.method)) {
      const user = await requireUser(req, res, ["MANAGER", "OWNER"]);
      if (!user) return;
      if (req.method === "GET") return await json(res, 200, { items: await listInventory(db, true, true) });
      await db.exec(res.submission ? "SAVEPOINT operation" : "BEGIN");
      try {
        const item = await changeInventory(db, req.parsedBody, user, audit, now);
        await db.exec(res.submission ? "RELEASE operation" : "COMMIT");
        return await json(res, 200, { item });
      } catch (error) {
        await db.exec(res.submission ? "ROLLBACK TO operation; RELEASE operation" : "ROLLBACK");
        return await json(res, error.code === "23505" ? 409 : 400, { error: error.code === "23505" ? "An item with that name already exists." : error.message });
      }
    }
    if (req.method === "GET" && pathname === "/api/custody") {
      const user = await requireUser(req, res);
      if (!user) return;
      const clauses = [];
      const params = [];
      if (url.searchParams.get("sourceReference")) {
        clauses.push("c.source_reference = ?");
        params.push(url.searchParams.get("sourceReference"));
      }
      if (url.searchParams.get("actorId")) {
        clauses.push("c.actor_id = ?");
        params.push(url.searchParams.get("actorId"));
      }
      const exportRange = url.searchParams.get('period') ? reportRange(url) : null;
      if (exportRange) {
        clauses.push(reportDate('c.created_at', exportRange));
        if (user.role === 'ACCOUNTANT') clauses.push("u.role NOT IN ('OWNER','MANAGER')");
      }
      const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
      return await json(res, 200, {
        people: await listActivityPeople(db),
        receipts: await db.prepare(`
          SELECT c.*, u.name AS actor_name, u.role AS actor_role_name,
            COALESCE(
              (SELECT service FROM service_logs s WHERE c.source_type = 'SERVICE_LOG' AND c.source_reference = 'SERVICE-' || s.id),
              (SELECT service FROM batches b WHERE c.source_type = 'BATCH' AND c.source_reference = b.reference),
              CASE WHEN c.source_type = 'TAKEOUT' THEN 'TAKEOUT' END
            ) AS service,
            EXISTS (SELECT 1 FROM reversible_entries e WHERE e.receipt_id = c.id) AS reversible,
            EXISTS (SELECT 1 FROM reversals r WHERE r.receipt_id = c.id) AS reversed
          FROM custody_receipts c JOIN users u ON u.id = c.actor_id
          ${where} ORDER BY c.id DESC ${exportRange ? '' : 'LIMIT 200'}
        `).all(...params)
      });
    }
    if (req.method === "GET" && pathname === "/api/eod") {
      const user = await requireUser(req, res, ["WAITER", "KITCHEN", "ACCOUNTANT"]);
      if (!user) return;
      const date = url.searchParams.get("date");
      const service = url.searchParams.get("service");
      if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date.startsWith("0000") || Number.isNaN(Date.parse(`${date}T00:00:00Z`)) || new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date) {
        return await json(res, 400, { error: "A valid EOD date is required." });
      }
      if (!service || !["ALL", "LUNCH", "DINNER", "CATERING"].includes(service)) return await json(res, 400, { error: "A valid service period is required." });
      const receiptDateClause = "(c.created_at AT TIME ZONE 'Asia/Manila')::date = ?::date";
      const paymentDateClause = "(p.created_at AT TIME ZONE 'Asia/Manila')::date = ?::date";
      const summary = { role: user.role, date, service, entries: [] };
      summary.submission = await db.prepare('SELECT e.*, r.name AS reviewer_name FROM eod_reports e LEFT JOIN users r ON r.id = e.reviewer_id WHERE e.submitted_by = ? AND e.report_date = ?::date AND e.service = ?').get(user.id, date, service) || null;
      summary.spoilageOptions = user.role === 'ACCOUNTANT' ? [] : await eligibleSpoilage(db, user.id, date, service);
      if (summary.submission) {
        summary.submission.spoilage = await linkedSpoilage(db, [summary.submission.id]);
        summary.submission.history = await historyFor(db, summary.submission.id);
      }
      if (user.role === "WAITER" || user.role === "KITCHEN") {
        summary.entries = await db.prepare(`
          SELECT c.id, c.receipt_number AS reference, c.source_type AS type, c.action,
            c.source_reference, c.station, c.kilos, c.condition, c.created_at,
            c.correction_of, EXISTS (SELECT 1 FROM reversals r WHERE r.receipt_id = c.id) AS reversed,
            COALESCE((SELECT s.service FROM service_logs s WHERE c.source_type = 'SERVICE_LOG' AND c.source_reference = 'SERVICE-' || s.id),
              (SELECT b.service FROM batches b WHERE c.source_type = 'BATCH' AND c.source_reference = b.reference)) AS service,
            COALESCE((SELECT json_agg(json_build_object('name', COALESCE(d.name, raw.name), 'kilos', (item->>'kilos')::numeric) ORDER BY d.name, raw.name)
              FROM json_array_elements(c.items_json::json) item
              LEFT JOIN stock_items raw ON raw.id = (item->>'stockItemId')::integer
              LEFT JOIN stock_items d ON d.id = (item->>'dishId')::integer), '[]'::json) AS items
          FROM custody_receipts c
          WHERE c.actor_id = ? AND c.actor_role = ? AND ${receiptDateClause}
            AND c.source_type IN ('SERVICE_LOG', 'BATCH')
            AND (? = 'ALL' OR COALESCE((SELECT s.service FROM service_logs s WHERE c.source_type = 'SERVICE_LOG' AND c.source_reference = 'SERVICE-' || s.id),
              (SELECT b.service FROM batches b WHERE c.source_type = 'BATCH' AND c.source_reference = b.reference)) = ?)
          ORDER BY c.created_at, c.id
        `).all(user.id, user.role, date, service, service);
        if (user.role === "KITCHEN") {
          summary.deliveries = await db.prepare(`SELECT c.receipt_number AS reference, c.source_reference, c.kilos, c.condition, c.created_at, d.supplier_name
            FROM custody_receipts c LEFT JOIN deliveries d ON d.reference = c.source_reference
            WHERE c.source_type = 'DELIVERY' AND c.correction_of IS NULL
              AND NOT EXISTS (SELECT 1 FROM reversals r WHERE r.receipt_id = c.id)
              AND (c.created_at AT TIME ZONE 'Asia/Manila')::date = ?::date
            ORDER BY c.created_at`).all(date);
        }
      } else {
        summary.entries = await db.prepare(`
          SELECT p.id, p.reference, p.amount, p.method, p.status, p.proof_photo,
            p.created_at, p.approved_at, p.released_at,
            pr.reference AS purchase_reference, s.name AS supplier_name,
            COALESCE(a.name, '') AS approved_by_name, COALESCE(r.name, '') AS released_by_name
          FROM payments p
          JOIN purchase_requests pr ON pr.id = p.purchase_request_id
          LEFT JOIN suppliers s ON s.id = pr.supplier_id
          LEFT JOIN users a ON a.id = p.approved_by
          LEFT JOIN users r ON r.id = p.released_by
          WHERE p.prepared_by = ? AND ${paymentDateClause}
          ORDER BY p.created_at, p.id
        `).all(user.id, date);
      }
      summary.totals = user.role === "ACCOUNTANT"
        ? { count: summary.entries.length, amount: summary.entries.reduce((total, entry) => total + Number(entry.amount || 0), 0), released: summary.entries.filter(entry => entry.status === "RELEASED").length, pending: summary.entries.filter(entry => entry.status === "PENDING_APPROVAL").length }
        : { count: summary.entries.length, kilos: summary.entries.filter(entry => !entry.reversed && !entry.correction_of).reduce((total, entry) => total + Number(entry.kilos || 0), 0), reversed: summary.entries.filter(entry => entry.reversed).length };
      if (user.role === "KITCHEN") {
        summary.kitchen = await db.prepare(`
          SELECT COALESCE(SUM(b.raw_kilos), 0) AS used_today,
            COALESCE(SUM(b.cooked_kilos), 0) AS cooked_today,
            COALESCE(SUM(b.freezer_kilos), 0) AS freezer_added,
            COUNT(DISTINCT b.dish_id) AS dishes_made,
            COUNT(DISTINCT b.id) AS batches_made
          FROM batches b
          WHERE b.created_by = ? AND (b.created_at AT TIME ZONE 'Asia/Manila')::date = ?::date
            AND (? = 'ALL' OR b.service = ?)
            AND NOT EXISTS (SELECT 1 FROM custody_receipts c JOIN reversals r ON r.receipt_id = c.id WHERE c.source_type = 'BATCH' AND c.source_reference = b.reference)
        `).get(user.id, date, service, service);
        summary.kitchen.displayed_today = (await db.prepare(`SELECT COALESCE(SUM(sl.kilos),0) AS kilos FROM service_logs sl
          WHERE sl.actor_id = ? AND sl.kind = 'DISPLAY' AND (sl.created_at AT TIME ZONE 'Asia/Manila')::date = ?::date
            AND (? = 'ALL' OR sl.service = ?)
            AND NOT EXISTS (SELECT 1 FROM custody_receipts c JOIN reversals r ON r.receipt_id = c.id WHERE c.source_type = 'SERVICE_LOG' AND c.source_reference = 'SERVICE-' || sl.id)`)
          .get(user.id, date, service, service)).kilos;
        summary.kitchen.freezer_balance = null;
        summary.kitchen.balance_left = null;
      }
      return await json(res, 200, summary);
    }
    if (req.method === "POST" && pathname === "/api/eod") {
      const user = await requireUser(req, res, ["WAITER", "KITCHEN", "ACCOUNTANT"]);
      if (!user) return;
      const { date, service, payload, spoilageLogIds } = req.parsedBody || {};
      if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date.startsWith('0000') || Number.isNaN(Date.parse(`${date}T00:00:00Z`)) || new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date) return await json(res, 400, { error: "A valid EOD date is required." });
      if (!['ALL','LUNCH','DINNER','CATERING'].includes(service) || !payload || typeof payload !== 'object' || Array.isArray(payload)) return await json(res, 400, { error: "A valid service and EOD details are required." });
      if (spoilageLogIds !== undefined && (!Array.isArray(spoilageLogIds)
          || spoilageLogIds.some(id => !Number.isInteger(id) || id <= 0 || id > 2147483647)
          || new Set(spoilageLogIds).size !== spoilageLogIds.length)) return await json(res, 400, { error: 'Choose each valid spoilage log only once.' });
      if (user.role === 'ACCOUNTANT' && spoilageLogIds?.length) return await json(res, 403, { error: 'Only Waiter and Kitchen EODs can link spoilage logs.' });
      const allowedFields = {
        WAITER: ['clockIn','clockOut','spoiledFood','freezerFoodTaken','refillDishes','wasteNotes','handoverNotes'],
        KITCHEN: ['spoiledFood','freezerFoodTaken','cookedDishes','reheatedFood','reheatFor','wasteNotes','handoverNotes'],
        ACCOUNTANT: ['paymentMethods','activePaymentMethod','cashCount','bankTotal','gcashTotal','otherTotal','variance','reconciliationNotes','pendingItems']
      }[user.role];
      if (user.role === 'WAITER' && !['clockIn', 'clockOut'].every(field => typeof payload[field] === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(payload[field]))) return await json(res, 400, { error: 'Valid clock-in and clock-out attendance times are required (00:00–23:59).' });
      if (user.role === 'ACCOUNTANT' && (payload.variance === undefined || payload.variance === '')) return await json(res, 400, { error: 'Enter the variance (use 0 when balanced).' });
      const clean = {};
      for (const field of allowedFields) {
        const value = payload[field];
        if (['cashCount','bankTotal','gcashTotal','otherTotal','variance'].includes(field)) {
          if (value !== undefined && value !== '' && (!Number.isFinite(Number(value)) || field !== 'variance' && Number(value) < 0)) return await json(res, 400, { error: `Enter a valid ${field} value.` });
          clean[field] = value === '' || value === undefined ? null : Number(value);
        } else {
          if (value !== undefined && (typeof value !== 'string' || value.length > 2000)) return await json(res, 400, { error: `EOD field ${field} must be text up to 2,000 characters.` });
          clean[field] = String(value || '').trim();
        }
      }
      if (user.role === 'ACCOUNTANT') {
        const methods = clean.paymentMethods ? clean.paymentMethods.split(',').filter(Boolean) : [];
        if (!methods.length || methods.some(method => !['CASH','BANK','GCASH','OTHER','NONE'].includes(method)) || new Set(methods).size !== methods.length || methods.includes('NONE') && methods.length > 1) return await json(res, 400, { error: 'Choose one or more valid payment types, or select No payments.' });
        if (!['CASH','BANK','GCASH','OTHER','NONE'].includes(clean.activePaymentMethod) || !methods.includes(clean.activePaymentMethod)) return await json(res, 400, { error: 'Choose the payment type currently being entered.' });
        const amountFields = { CASH: 'cashCount', BANK: 'bankTotal', GCASH: 'gcashTotal', OTHER: 'otherTotal' };
        for (const method of methods) if (method !== 'NONE' && clean[amountFields[method]] === null) return await json(res, 400, { error: `Enter the ${method === 'GCASH' ? 'GCash' : method.toLowerCase()} total you handled.` });
      }
      if (clean.spoiledFood && !clean.wasteNotes) return await json(res, 400, { error: 'Add the reason for spoiled food in Waste details.' });
      if (user.role === 'KITCHEN' && clean.reheatedFood && !clean.reheatFor) return await json(res, 400, { error: 'Enter which service the reheated food is for.' });
      if (user.role === 'WAITER' || user.role === 'KITCHEN') {
        clean.activity = await db.prepare(`SELECT c.receipt_number AS reference, c.action, c.source_reference, c.kilos, c.condition, c.created_at,
          c.correction_of, EXISTS (SELECT 1 FROM reversals r WHERE r.receipt_id = c.id) AS reversed,
          COALESCE((SELECT s.service FROM service_logs s WHERE c.source_type = 'SERVICE_LOG' AND c.source_reference = 'SERVICE-' || s.id),
            (SELECT b.service FROM batches b WHERE c.source_type = 'BATCH' AND c.source_reference = b.reference)) AS service
          FROM custody_receipts c WHERE c.actor_id = ? AND c.actor_role = ? AND (c.created_at AT TIME ZONE 'Asia/Manila')::date = ?::date
            AND c.source_type IN ('SERVICE_LOG','BATCH') AND (? = 'ALL' OR COALESCE((SELECT s.service FROM service_logs s WHERE c.source_type = 'SERVICE_LOG' AND c.source_reference = 'SERVICE-' || s.id),
              (SELECT b.service FROM batches b WHERE c.source_type = 'BATCH' AND c.source_reference = b.reference)) = ?)
          ORDER BY c.created_at, c.id`).all(user.id, user.role, date, service, service);
        if (user.role === 'KITCHEN') {
          clean.deliveries = await db.prepare(`SELECT c.receipt_number AS reference, c.source_reference, c.kilos, c.condition, c.created_at, d.supplier_name
            FROM custody_receipts c LEFT JOIN deliveries d ON d.reference = c.source_reference
            WHERE c.source_type = 'DELIVERY' AND c.correction_of IS NULL
              AND NOT EXISTS (SELECT 1 FROM reversals r WHERE r.receipt_id = c.id)
              AND (c.created_at AT TIME ZONE 'Asia/Manila')::date = ?::date
            ORDER BY c.created_at`).all(date);
        }
      } else {
        clean.activity = await db.prepare(`SELECT p.reference, p.amount, p.method, p.status, pr.reference AS purchase_reference,
          s.name AS supplier_name, p.created_at, p.approved_at, p.released_at
          FROM payments p JOIN purchase_requests pr ON pr.id = p.purchase_request_id LEFT JOIN suppliers s ON s.id = pr.supplier_id
          WHERE p.prepared_by = ? AND (p.created_at AT TIME ZONE 'Asia/Manila')::date = ?::date ORDER BY p.created_at, p.id`).all(user.id, date);
      }
      const existing = await db.prepare('SELECT * FROM eod_reports WHERE submitted_by = ? AND role = ? AND report_date = ? AND service = ?').get(user.id, user.role, date, service);
      if (existing && existing.status !== 'CORRECTION_REQUESTED') return await json(res, 409, { error: 'An EOD for this date and service has already been submitted. Ask a Manager or Owner to request a correction first.' });
      // Older clients omit the selection; keep their existing links rather than silently clearing them.
      const selectedIds = spoilageLogIds ?? (existing ? (await linkedSpoilage(db, [existing.id])).map(row => row.service_log_id) : []);
      const eligible = selectedIds.length ? await eligibleSpoilage(db, user.id, date, service) : [];
      const selected = selectedIds.map(id => eligible.find(row => row.service_log_id === id));
      if (selected.some(row => !row)) return await json(res, 409, { error: 'A selected spoilage log is unavailable, reversed, or outside your station, date or service. Generate EOD again and review the selection.' });
      const reference = existing?.reference || `EOD-${date.replaceAll('-', '')}-${user.id}-${service}`;
      await db.exec(res.submission ? 'SAVEPOINT operation' : 'BEGIN');
      try {
        if (existing) await ensureBaseline(db, existing);
        const report = await db.prepare(`INSERT INTO eod_reports (reference, submitted_by, role, report_date, service, payload, status, reviewer_id, reviewer_note, created_at, reviewed_at, updated_at)
          VALUES (?, ?, ?, ?::date, ?, ?::jsonb, 'SUBMITTED', NULL, NULL, ?, NULL, ?)
          ON CONFLICT (submitted_by, role, report_date, service) DO UPDATE SET payload = EXCLUDED.payload, status = 'RESUBMITTED', reviewer_id = NULL, reviewer_note = NULL, reviewed_at = NULL, updated_at = EXCLUDED.updated_at
          RETURNING *`).get(reference, user.id, user.role, date, service, JSON.stringify(clean), now(), now());
        await db.prepare('DELETE FROM eod_spoilage_entries WHERE eod_report_id = ?').run(report.id);
        for (const row of selected) await db.prepare(`INSERT INTO eod_spoilage_entries
          (eod_report_id, service_log_id, stock_item_id, kilos, reason, created_by, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)`).run(report.id, row.service_log_id, row.stock_item_id, row.kilos, row.reason, user.id, now());
        await appendRevision(db, report);
        report.spoilage = await linkedSpoilage(db, [report.id]);
        await audit(user, existing ? 'EOD_RESUBMITTED' : 'EOD_SUBMITTED', 'eod_report', report.id, { reference });
        await db.exec(res.submission ? 'RELEASE operation' : 'COMMIT');
        return await json(res, existing ? 200 : 201, { report });
      } catch (error) {
        await db.exec(res.submission ? 'ROLLBACK TO operation; RELEASE operation' : 'ROLLBACK');
        throw error;
      }
    }
    if (req.method === "GET" && pathname === "/api/eod/submissions") {
      const user = await requireUser(req, res, ['MANAGER', 'OWNER']);
      if (!user) return;
      const status = url.searchParams.get('status');
      const clauses = [], params = [];
      if (status && ['SUBMITTED','CORRECTION_REQUESTED','RESUBMITTED','REVIEWED'].includes(status)) { clauses.push('e.status = ?'); params.push(status); }
      const exportRange = url.searchParams.has('period') ? reportRange(url) : null;
      if (exportRange) { clauses.push('e.report_date BETWEEN ?::date AND ?::date'); params.push(exportRange.start, exportRange.end); }
      const where = clauses.length ? 'WHERE ' + clauses.join(' AND ') : '';
      const reports = await db.prepare(`SELECT e.*, u.name AS submitted_by_name, r.name AS reviewer_name
        FROM eod_reports e JOIN users u ON u.id = e.submitted_by LEFT JOIN users r ON r.id = e.reviewer_id
        ${where} ORDER BY CASE WHEN e.status IN ('SUBMITTED','RESUBMITTED') THEN 0 ELSE 1 END, e.report_date DESC, e.created_at DESC ${exportRange ? '' : 'LIMIT 300'}`).all(...params);
      const spoilage = await linkedSpoilage(db, reports.map(report => report.id));
      for (const report of reports) {
        report.spoilage = spoilage.filter(row => row.eod_report_id === report.id);
        report.history = await historyFor(db, report.id);
      }
      return await json(res, 200, { reports });
    }
    const eodReview = pathname.match(/^\/api\/eod\/submissions\/(\d+)\/(correction|review)$/);
    if (req.method === "POST" && eodReview) {
      const user = await requireUser(req, res, ['MANAGER', 'OWNER']);
      if (!user) return;
      const report = await db.prepare('SELECT * FROM eod_reports WHERE id = ?').get(Number(eodReview[1]));
      if (!report) return await json(res, 404, { error: 'EOD report not found.' });
      if (!['SUBMITTED', 'RESUBMITTED'].includes(report.status)) return await json(res, 409, { error: `This EOD is ${report.status.toLowerCase().replaceAll('_', ' ')} and cannot be reviewed again.` });
      const note = String(req.parsedBody?.note || '').trim();
      if (note.length > 2000) return await json(res, 400, { error: 'Review note must be 2,000 characters or less.' });
      if (eodReview[2] === 'correction' && !note) return await json(res, 400, { error: 'Add a correction note so the staff member knows what to fix.' });
      await db.exec(res.submission ? 'SAVEPOINT operation' : 'BEGIN');
      try {
        const revision = await ensureBaseline(db, report);
        if (req.parsedBody?.revisionId !== undefined && req.parsedBody.revisionId !== revision.id) {
          await db.exec(res.submission ? 'ROLLBACK TO operation; RELEASE operation' : 'ROLLBACK');
          return await json(res, 409, { error: 'The EOD revision changed. Reload before reviewing.' });
        }
        if (eodReview[2] === 'correction') {
          await db.prepare("UPDATE eod_reports SET status = 'CORRECTION_REQUESTED', reviewer_id = ?, reviewer_note = ?, updated_at = ? WHERE id = ?").run(user.id, note, now(), report.id);
        } else {
          await db.prepare("UPDATE eod_reports SET status = 'REVIEWED', reviewer_id = ?, reviewer_note = ?, reviewed_at = ?, updated_at = ? WHERE id = ?").run(user.id, note || null, now(), now(), report.id);
        }
        await db.prepare(`INSERT INTO eod_review_events (eod_report_id, revision_id, action, reviewer_id, note, created_at)
          VALUES (?, ?, ?, ?, ?, ?)`).run(report.id, revision.id, eodReview[2], user.id, note, now());
        await audit(user, eodReview[2] === 'correction' ? 'EOD_CORRECTION_REQUESTED' : 'EOD_REVIEWED', 'eod_report', report.id, { reference: report.reference });
        await db.exec(res.submission ? 'RELEASE operation' : 'COMMIT');
        return await json(res, 200, { report: await db.prepare('SELECT * FROM eod_reports WHERE id = ?').get(report.id) });
      } catch (error) {
        await db.exec(res.submission ? 'ROLLBACK TO operation; RELEASE operation' : 'ROLLBACK');
        throw error;
      }
    }
    if (req.method === "GET" && pathname === "/api/alerts") {
      const user = await requireUser(req, res);
      if (!user) return;
      return await json(res, 200, { alerts: await db.prepare(`
        SELECT a.*, u.name AS acknowledged_name
        FROM alerts a LEFT JOIN users u ON u.id = a.acknowledged_by
        WHERE a.target_role IN (?, 'OWNER') ORDER BY a.id DESC LIMIT 100
      `).all(user.role) });
    }
    if (req.method === "POST" && pathname === "/api/requests") {
      const user = await requireUser(req, res, ["MANAGER", "OWNER"]);
      if (!user) return;
      const body = req.parsedBody;
      if (!Array.isArray(body.items) || !body.items.length) return await json(res, 400, { error: "At least one item row is required." });
      const items = [];
      const seen = new Set();
      let totalCents = 0, totalQuantity = 0;
      const inventory = await listInventory(db);
      for (const row of body.items) {
        if (!row || typeof row !== 'object') return await json(res, 400, { error: "Each item must be valid." });
        const stockItemId = Number(row.stockItemId), kilos = Number(row.kilos);
        if (!Number.isSafeInteger(stockItemId) || !/^[0-9]+$/.test(String(row.kilos)) || !Number.isSafeInteger(kilos) || kilos <= 0) return await json(res, 400, { error: "Each quantity must be a valid positive whole number." });
        if (seen.has(stockItemId)) return await json(res, 400, { error: "Combine duplicate items into one row." });
        seen.add(stockItemId);
        const stock = inventory.find(item => item.id === stockItemId);
        if (!stock || !tracksStock(stock.name)) return await json(res, 400, { error: "A valid tracked stock item is required. Ice and water do not use stock requests." });
        const price = row.unitPrice === undefined ? stock.recentPrice : row.unitPrice;
        const unitPrice = Number(price), cents = Math.round(unitPrice * 100);
        if (!/^\d+(\.\d{1,2})?$/.test(String(price)) || !Number.isSafeInteger(cents) || unitPrice >= 1e14 || !Number.isSafeInteger(cents * kilos)) return await json(res, 400, { error: "Each unit price must be a valid nonnegative amount with up to 2 decimal places and a safe line total." });
        if (row.description !== undefined && (typeof row.description !== 'string' || row.description.length > 500)) return await json(res, 400, { error: "Each description must be valid text up to 500 characters." });
        totalCents += cents * kilos;
        totalQuantity += kilos;
        if (!Number.isSafeInteger(totalCents) || !Number.isSafeInteger(totalQuantity)) return await json(res, 400, { error: "A valid request total is required; this request is too large." });
        items.push({ stockItemId, kilos, unitPrice, description: row.description ?? stock.category, unit: stock.unit });
      }
      const reference = nextReference("RF");
      const createdAt = now();
      await db.exec(res.submission ? "SAVEPOINT operation" : "BEGIN");
      try {
        const result = await db.prepare(`
          INSERT INTO requests (reference, service, requested_by, status, notes, created_at)
          VALUES (?, ?, ?, 'DRAFT', ?, ?)
        `).run(reference, body.service || "LUNCH", user.id, body.notes || null, createdAt);
        const addItem = await db.prepare("INSERT INTO request_items (request_id, stock_item_id, kilos, unit_price, description, unit) VALUES (?, ?, ?, ?, ?, ?)");
        for (const item of items) await addItem.run(result.lastInsertRowid, item.stockItemId, item.kilos, item.unitPrice, item.description, item.unit);
        await audit(user, "REQUEST_CREATED", "request", result.lastInsertRowid, { reference, totalCost: totalCents / 100, totalQuantity });
        await db.exec(res.submission ? "RELEASE operation" : "COMMIT");
        return await json(res, 201, { request: { ...await db.prepare("SELECT * FROM requests WHERE id = ?").get(result.lastInsertRowid), items, totalQuantity, totalCost: totalCents / 100 } });
      } catch (error) {
        await db.exec(res.submission ? "ROLLBACK TO operation; RELEASE operation" : "ROLLBACK");
        throw error;
      }
    }
    if (req.method === "GET" && pathname === "/api/requests") {
      const user = await requireUser(req, res, ["MANAGER", "OWNER"]);
      if (!user) return;
      return await json(res, 200, { requests: await db.prepare(`
        SELECT r.*, u.name AS requested_by_name,
          (SELECT json_agg(json_build_object('id', company.id, 'name', company.name, 'lastPrice', previous.price)
            ORDER BY previous.ordered_at DESC NULLS LAST, previous.purchase_id DESC NULLS LAST, company.name)
            FROM suppliers company LEFT JOIN LATERAL (
              SELECT COALESCE(pi.draft_price, (
                SELECT adjustment.actual_paid_price FROM payment_price_adjustments adjustment
                JOIN payments payment ON payment.id=adjustment.payment_id
                WHERE adjustment.purchase_item_id=pi.id AND payment.status IN ('APPROVED','RELEASED')
                ORDER BY adjustment.id DESC LIMIT 1), pi.estimated_price) AS price,
                purchase.created_at AS ordered_at, purchase.id AS purchase_id
              FROM purchase_items pi JOIN purchase_requests purchase ON purchase.id=pi.purchase_request_id
              WHERE pi.stock_item_id=r.replenishment_stock_item_id AND purchase.supplier_id=company.id
                AND purchase.status IN ('APPROVED','PENDING_PAYMENT','PARTIAL','PAID')
              ORDER BY purchase.created_at DESC, purchase.id DESC, pi.id DESC LIMIT 1
            ) previous ON TRUE
            WHERE company.active=1 AND r.replenishment_stock_item_id IS NOT NULL) AS replenishment_suppliers,
          (SELECT p.reference FROM purchase_requests p WHERE p.request_id=r.id ORDER BY p.id DESC LIMIT 1) AS purchase_reference,
          (SELECT h.status FROM hermes_purchase_orders h JOIN purchase_requests p ON p.id=h.purchase_request_id WHERE p.request_id=r.id ORDER BY h.id DESC LIMIT 1) AS hermes_status,
          (SELECT COALESCE(SUM(kilos), 0) FROM request_items ri WHERE ri.request_id = r.id) AS kilos,
          (SELECT CASE WHEN COUNT(unit_price) = COUNT(*) THEN SUM(kilos::numeric * unit_price) END FROM request_items ri WHERE ri.request_id = r.id) AS total_cost,
          (SELECT json_agg(json_build_object('stockItemId', ri.stock_item_id, 'name', s.name, 'description', ri.description, 'unit', COALESCE(ri.unit, s.unit), 'quantity', ri.kilos, 'unitPrice', ri.unit_price, 'total', ri.kilos::numeric * ri.unit_price) ORDER BY ri.id)
            FROM request_items ri JOIN stock_items s ON s.id = ri.stock_item_id WHERE ri.request_id = r.id) AS items
        FROM requests r JOIN users u ON u.id = r.requested_by
        ORDER BY r.id DESC LIMIT 100
      `).all() });
    }
    if (req.method === "POST" && pathname === "/api/purchases") {
      const user = await requireUser(req, res, ["ACCOUNTANT", "MANAGER", "OWNER"]);
      if (!user) return;
      const body = req.parsedBody;
      const items = safeItems(body.items);
      const reference = nextReference("PR");
      const totalEstimate = items.reduce((sum, item) => sum + item.kilos * Number(item.estimatedPrice || 0), 0);
      await db.exec(res.submission ? "SAVEPOINT operation" : "BEGIN");
      try {
        const supplierId=await require('./supplier-routing').supplierForItems(db,items,body.supplierId ? Number(body.supplierId) : null);
        const purchase = await db.prepare(`
          INSERT INTO purchase_requests
            (reference, request_id, supplier_id, status, total_estimate, prepared_by, created_at)
          VALUES (?, ?, ?, 'PENDING_APPROVAL', ?, ?, ?)
        `).run(reference, body.requestId ? Number(body.requestId) : null, supplierId, totalEstimate, user.id, now());
        const addItem = await db.prepare(`
          INSERT INTO purchase_items (purchase_request_id, stock_item_id, kilos, estimated_price)
          VALUES (?, ?, ?, ?)
        `);
        for (const item of items) await addItem.run(purchase.lastInsertRowid, item.stockItemId, item.kilos, Number(item.estimatedPrice || 0));
        await audit(user, "PURCHASE_REQUEST_CREATED", "purchase_request", purchase.lastInsertRowid, { reference, totalEstimate });
        await createAlert("PENDING APPROVAL", `Purchase ${reference} is waiting for Manager approval.`, "MANAGER", reference, user);
        await db.exec(res.submission ? "RELEASE operation" : "COMMIT");
        return await json(res, 201, { purchase: await db.prepare("SELECT * FROM purchase_requests WHERE id = ?").get(purchase.lastInsertRowid) });
      } catch (error) {
        await db.exec(res.submission ? "ROLLBACK TO operation; RELEASE operation" : "ROLLBACK");
        throw error;
      }
    }
    if (req.method === "GET" && pathname === "/api/purchases") {
      const user = await requireUser(req, res);
      if (!user) return;
      const approvedOnly = ['APPROVED', 'PENDING_PAYMENT'].includes(url.searchParams.get('status'));
      const supplierPaymentDetails = ['ACCOUNTANT', 'MANAGER', 'OWNER'].includes(user.role);
      return await json(res, 200, { purchases: await db.prepare(`
        SELECT p.*, s.id AS supplier_id, s.name AS supplier_name, COALESCE(s.category,s.source_type) AS supplier_category,
          ${supplierPaymentDetails ? 's.bank_name, s.account_name, s.account_number, s.payment_instructions' : 'NULL AS bank_name, NULL AS account_name, NULL AS account_number, NULL AS payment_instructions'},
          u.name AS prepared_by_name, a.name AS approved_by_name,
          ROUND((p.total_estimate * (1 + ?::double precision))::numeric, 2) AS authorization_limit,
          CASE WHEN EXISTS (SELECT 1 FROM purchase_items effective_pi WHERE effective_pi.purchase_request_id = p.id)
            THEN COALESCE((SELECT SUM(${payableQuantity('effective_pi')} * COALESCE(effective_pi.draft_price, (SELECT adjustment.actual_paid_price FROM payment_price_adjustments adjustment WHERE adjustment.purchase_item_id = effective_pi.id ORDER BY adjustment.id DESC LIMIT 1), effective_pi.estimated_price)) FROM purchase_items effective_pi WHERE effective_pi.purchase_request_id = p.id), p.total_estimate)
            ELSE COALESCE((SELECT adjustment.actual_paid_price FROM payment_price_adjustments adjustment WHERE adjustment.purchase_request_id = p.id AND adjustment.purchase_item_id IS NULL ORDER BY adjustment.id DESC LIMIT 1), p.total_estimate)
          END AS effective_total_estimate,
          COALESCE((SELECT payment_read.is_read FROM payment_invoice_reads payment_read WHERE payment_read.user_id = ? AND payment_read.purchase_request_id = p.id), FALSE) AS is_read,
          ROUND((COALESCE((SELECT SUM(amount) FROM payments WHERE purchase_request_id = p.id AND status!='DECLINED'), 0))::numeric, 2) AS payment_total,
          ROUND((COALESCE((SELECT SUM(COALESCE(paid_amount, amount)) FROM payments WHERE purchase_request_id = p.id AND status = 'RELEASED'), 0))::numeric, 2) AS released_total,
          COALESCE((SELECT json_agg(json_build_object('id', pi.id, 'name', si.name, 'quantity', ${payableQuantity('pi')}, 'orderedQuantity', pi.kilos, 'unit', si.unit, 'unitPrice', pi.estimated_price, 'draftPrice', pi.draft_price, 'actualPaidPrice', COALESCE(pi.draft_price, (SELECT adjustment.actual_paid_price FROM payment_price_adjustments adjustment WHERE adjustment.purchase_item_id = pi.id ORDER BY adjustment.id DESC LIMIT 1), pi.estimated_price), 'actualPaidReason', COALESCE(pi.draft_reason, (SELECT adjustment.reason_for_change FROM payment_price_adjustments adjustment WHERE adjustment.purchase_item_id = pi.id ORDER BY adjustment.id DESC LIMIT 1)), 'lineTotal', ${payableQuantity('pi')} * pi.estimated_price) ORDER BY si.name)
            FROM purchase_items pi JOIN stock_items si ON si.id = pi.stock_item_id WHERE pi.purchase_request_id = p.id), '[]'::json) AS items
        FROM purchase_requests p
        JOIN users u ON u.id = p.prepared_by
        LEFT JOIN users a ON a.id = p.approved_by
        LEFT JOIN suppliers s ON s.id = p.supplier_id
        ${approvedOnly ? "WHERE p.status IN ('APPROVED', 'PENDING_PAYMENT', 'PARTIAL')" : ''}
        ORDER BY p.id DESC ${approvedOnly ? '' : 'LIMIT 100'}
      `).all(PAYMENT_ALLOWANCE_RATE, user.id) });
    }
    if (req.method === 'PUT' && pathname === '/api/purchases/draft-prices') {
      const user = await requireUser(req, res, ['ACCOUNTANT']);
      if (!user) return;
      // Accept the current { priceChanges } payload plus the prior array and
      // { items } shapes so older clients can still save during rollout.
      const items = Array.isArray(req.parsedBody)
        ? req.parsedBody
        : req.parsedBody?.priceChanges ?? req.parsedBody?.items;
      if (!Array.isArray(items) || items.length < 1 || items.length > 100) return await json(res, 400, { error: 'Submit between 1 and 100 price changes.' });
      const changes = items.map(item => ({
        purchaseRequestId: Number(item.invoice_id ?? item.purchaseRequestId),
        purchaseItemId: Number(item.purchase_item_id ?? item.purchaseItemId),
        originalPrice: Number(item.original_price ?? item.originalPrice),
        draftPrice: Number(item.draft_price ?? item.draftPrice)
      }));
      if (changes.some(item => !Number.isSafeInteger(item.purchaseRequestId) || item.purchaseRequestId <= 0 || !Number.isSafeInteger(item.purchaseItemId) || item.purchaseItemId <= 0 || !Number.isFinite(item.originalPrice) || item.originalPrice < 0 || !Number.isFinite(item.draftPrice) || item.draftPrice < 0 || item.draftPrice > 1000000)) return await json(res, 400, { error: 'Each change needs valid invoice, item, original price, and draft price values.' });
      if (new Set(changes.map(item => item.purchaseItemId)).size !== changes.length) return await json(res, 400, { error: 'An invoice item may only appear once in a batch.' });

      await db.exec('BEGIN');
      try {
        const savedItems = [];
        for (const change of changes) {
          const item = await db.prepare(`SELECT pi.id, pi.estimated_price, pr.status
            FROM purchase_items pi JOIN purchase_requests pr ON pr.id=pi.purchase_request_id
            WHERE pi.id=? AND pi.purchase_request_id=? FOR UPDATE`).get(change.purchaseItemId, change.purchaseRequestId);
          if (!item || !PAYABLE_PURCHASE_STATUSES.includes(item.status)) return await json(res, 404, { error: `Payable invoice item ${change.purchaseItemId} was not found.` });
          if (Math.abs(Number(item.estimated_price) - change.originalPrice) > 0.005) return await json(res, 409, { error: `The PO price for item ${change.purchaseItemId} changed. Refresh and review again.` });
          if (change.draftPrice < change.originalPrice * 0.95 || change.draftPrice > change.originalPrice * 1.05) return await json(res, 409, { error: 'Draft prices outside the 5% range require Owner approval.' });
          const saved = await db.prepare("UPDATE purchase_items SET draft_price=?,draft_reason='Correction' WHERE id=? RETURNING id,draft_price").get(change.draftPrice, change.purchaseItemId);
          await audit(user, 'PURCHASE_PRICE_DRAFT_SAVED', 'purchase_item', item.id, { purchaseRequestId: change.purchaseRequestId, originalPrice: change.originalPrice, draftPrice: change.draftPrice });
          savedItems.push(saved);
        }
        await db.exec('COMMIT');
        return await json(res, 200, { ok: true, count: savedItems.length, items: savedItems });
      } catch (error) {
        await db.exec('ROLLBACK');
        throw error;
      }
    }
    const draftPriceAction = pathname.match(/^\/api\/purchases\/(\d+)\/draft-price$/);
    if (req.method === 'PUT' && draftPriceAction) {
      const user = await requireUser(req, res, ['ACCOUNTANT']);
      if (!user) return;
      const purchaseId = Number(draftPriceAction[1]);
      const { purchaseItemId, originalPrice, draftPrice } = req.parsedBody;
      if (!Number.isSafeInteger(Number(purchaseItemId)) || Number(purchaseItemId) <= 0 || !Number.isFinite(Number(originalPrice)) || !Number.isFinite(Number(draftPrice)) || Number(draftPrice) < 0 || Number(draftPrice) > 1000000) return await json(res, 400, { error: 'A valid item and draft price are required.' });
      const item = await db.prepare(`SELECT pi.id, pi.estimated_price, pr.status FROM purchase_items pi JOIN purchase_requests pr ON pr.id=pi.purchase_request_id WHERE pi.id=? AND pi.purchase_request_id=?`).get(Number(purchaseItemId), purchaseId);
      if (!item || !PAYABLE_PURCHASE_STATUSES.includes(item.status)) return await json(res, 404, { error: 'Payable invoice item not found.' });
      if (Math.abs(Number(item.estimated_price) - Number(originalPrice)) > 0.005) return await json(res, 409, { error: 'The PO price changed. Refresh and review the invoice again.' });
      if (Number(draftPrice) < Number(originalPrice) * 0.95 || Number(draftPrice) > Number(originalPrice) * 1.05) return await json(res, 409, { error: 'Draft prices outside the 5% range require Owner approval.' });
      const saved = await db.prepare("UPDATE purchase_items SET draft_price=?,draft_reason='Correction' WHERE id=? RETURNING id,draft_price").get(Number(draftPrice), Number(purchaseItemId));
      await audit(user, 'PURCHASE_PRICE_DRAFT_SAVED', 'purchase_item', item.id, { purchaseId, originalPrice: Number(originalPrice), draftPrice: Number(draftPrice) });
      return await json(res, 200, { item: saved });
    }
    const paymentReadAction = pathname.match(/^\/api\/purchases\/(\d+)\/read$/);
    if (req.method === "POST" && paymentReadAction) {
      const user = await requireUser(req, res, ["ACCOUNTANT"]);
      if (!user) return;
      const purchaseId = Number(paymentReadAction[1]);
      const purchase = await db.prepare("SELECT id, status FROM purchase_requests WHERE id = ?").get(purchaseId);
      if (!purchase) return await json(res, 404, { error: "Invoice not found." });
      if (!PAYABLE_PURCHASE_STATUSES.includes(purchase.status)) return await json(res, 409, { error: "Only payable invoices can be marked read." });
      const readAt = now();
      await db.prepare(`INSERT INTO payment_invoice_reads (user_id, purchase_request_id, is_read, read_at)
        VALUES (?, ?, TRUE, ?) ON CONFLICT (user_id, purchase_request_id)
        DO UPDATE SET is_read = TRUE, read_at = EXCLUDED.read_at`).run(user.id, purchaseId, readAt);
      return await json(res, 200, { ok: true, purchaseRequestId: purchaseId, is_read: true, read_at: readAt });
    }
    if (req.method === "GET" && pathname === "/api/payments") {
      const user = await requireUser(req, res, ["ACCOUNTANT", "MANAGER", "OWNER"]);
      if (!user) return;
      const from = url.searchParams.get('from'), to = url.searchParams.get('to');
      for (const date of [from, to].filter(Boolean)) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date.startsWith('0000') || Number.isNaN(Date.parse(`${date}T00:00:00Z`)) || new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date) return await json(res, 400, { error: 'A valid payment date is required.' });
      }
      if (from && to && from > to) return await json(res, 400, { error: 'From must be on or before To.' });
      const pageSize = url.searchParams.get('pageSize');
      if (pageSize !== null && !['5','8'].includes(pageSize)) return await json(res, 400, { error: 'A valid payment page size is required.' });
      const limit = pageSize ? Number(pageSize) : url.searchParams.has('page') ? 5 : 100;
      const requestedPage = Number(url.searchParams.get('page') || 1);
      if (!Number.isSafeInteger(requestedPage) || requestedPage < 1 || !Number.isSafeInteger((requestedPage - 1) * limit)) return await json(res, 400, { error: 'A valid payment page is required.' });
      const clauses = [], params = [];
      if (from) { clauses.push("(p.created_at AT TIME ZONE 'Asia/Manila')::date >= ?::date"); params.push(from); }
      if (to) { clauses.push("(p.created_at AT TIME ZONE 'Asia/Manila')::date <= ?::date"); params.push(to); }
      const amount = url.searchParams.get('amount'), method = url.searchParams.get('method');
      if (amount !== null && amount !== '') {
        if (!/^\d+(\.\d{1,2})?$/.test(amount) || !Number.isSafeInteger(Math.round(Number(amount) * 100))) return await json(res, 400, { error: 'A valid nonnegative amount with up to two decimal places is required.' });
        clauses.push('p.amount::numeric = ?::numeric'); params.push(amount);
      }
      if (method) {
        if (!['CASH', 'BANK', 'GCASH'].includes(method)) return await json(res, 400, { error: 'A valid payment method is required.' });
        clauses.push('p.method = ?'); params.push(method);
      }
      const supplier = url.searchParams.get('supplier');
      if (supplier) { clauses.push("EXISTS (SELECT 1 FROM purchase_requests filter_pr LEFT JOIN suppliers filter_s ON filter_s.id = filter_pr.supplier_id WHERE filter_pr.id = p.purchase_request_id AND filter_s.name ILIKE ?)"); params.push(`%${supplier}%`); }
      const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
      const total = (await db.prepare(`SELECT COUNT(*) AS count FROM payments p ${where}`).get(...params)).count;
      const totalPages = Math.max(1, Math.ceil(total / limit));
      const page = Math.min(requestedPage, totalPages);
      return await json(res, 200, { page, total, totalPages, payments: await db.prepare(`
        SELECT p.*, pr.reference AS purchase_reference, s.name AS supplier_name, u.name AS prepared_by_name,
          a.name AS approved_by_name, r.name AS released_by_name,
          pr.total_estimate, ROUND((pr.total_estimate * (1 + ?::double precision))::numeric, 2) AS authorization_limit,
          ROUND(((SELECT COALESCE(SUM(amount), 0) FROM payments WHERE purchase_request_id = p.purchase_request_id))::numeric, 2) AS payment_total,
          ROUND((COALESCE((SELECT SUM(${payableQuantity('history_pi')} * COALESCE(history_pi.draft_price,history_pi.estimated_price)) FROM purchase_items history_pi WHERE history_pi.purchase_request_id=pr.id),pr.total_estimate) - (SELECT COALESCE(SUM(COALESCE(paid_amount, amount)), 0) FROM payments WHERE purchase_request_id = p.purchase_request_id AND status = 'RELEASED'))::numeric, 2) AS remaining_balance
        FROM payments p
        JOIN purchase_requests pr ON pr.id = p.purchase_request_id
        LEFT JOIN suppliers s ON s.id = pr.supplier_id
        JOIN users u ON u.id = p.prepared_by
        LEFT JOIN users a ON a.id = p.approved_by
        LEFT JOIN users r ON r.id = p.released_by
        ${where} ORDER BY p.id DESC LIMIT ? OFFSET ?
      `).all(PAYMENT_ALLOWANCE_RATE, ...params, limit, (page - 1) * limit) });
    }
    const purchaseAction = pathname.match(/^\/api\/purchases\/(\d+)\/(approve|decline|hold)$/);
    if (req.method === "POST" && purchaseAction) {
      const user = await requireUser(req, res, ["MANAGER", "OWNER"]);
      if (!user) return;
      const purchaseId = Number(purchaseAction[1]);
      const purchase = await db.prepare("SELECT * FROM purchase_requests WHERE id = ?").get(purchaseId);
      if (!purchase) return await json(res, 404, { error: "Purchase request not found." });
      if (purchase.prepared_by === user.id) return await json(res, 403, { error: "Maker-checker rule: the preparer cannot approve this purchase." });
      if (purchaseAction[2] === "decline" && purchase.status !== "PENDING_APPROVAL") return await json(res, 409, { error: "Only pending purchases can be declined." });
      if (purchaseAction[2] === "approve" && !["PENDING_APPROVAL", "HELD"].includes(purchase.status)) return await json(res, 409, { error: "This purchase has already been reviewed." });
      const status = purchaseAction[2] === "approve" ? "APPROVED" : purchaseAction[2] === "decline" ? "DECLINED" : "HELD";
      await db.prepare("UPDATE purchase_requests SET status = ?, approved_by = ?, approved_at = ? WHERE id = ?").run(status, user.id, status === "APPROVED" ? now() : null, purchaseId);
      await audit(user, `PURCHASE_${purchaseAction[2].toUpperCase()}`, "purchase_request", purchaseId, { reference: purchase.reference });
      if (status === "APPROVED") await createCustodyReceipt(user, { sourceType: "PURCHASE_REQUEST", sourceReference: purchase.reference, action: "PURCHASE_APPROVED", kilos: 0, condition: "APPROVED" });
      return await json(res, 200, { purchase: await db.prepare("SELECT * FROM purchase_requests WHERE id = ?").get(purchaseId) });
    }
    if (req.method === 'GET' && pathname === '/api/payment-obligations') {
      if (!await requireUser(req,res,['OWNER','MANAGER','ACCOUNTANT'])) return;
      return await json(res,200,{obligations:await paymentDocuments.obligations(db)});
    }
    const invoiceRoute=pathname.match(/^\/api\/purchases\/(\d+)\/invoice$/);
    if (invoiceRoute && ['GET','POST'].includes(req.method)) {
      const actor=await requireUser(req,res,req.method==='POST'?['ACCOUNTANT']:['OWNER','MANAGER','ACCOUNTANT']);
      if (!actor) return;
      const purchaseId=Number(invoiceRoute[1]);
      if (!await db.prepare("SELECT id FROM purchase_requests WHERE id=? AND status IN ('APPROVED','PENDING_PAYMENT','PARTIAL','PAID')").get(purchaseId)) return await json(res,404,{error:'Approved purchase not found.'});
      if (req.method==='GET') {
        const invoice=await db.prepare('SELECT * FROM purchase_invoices WHERE purchase_request_id=?').get(purchaseId);
        if (invoice && url.searchParams.get('metadata')!=='1') {
          if (invoice.file) {
            try { invoice.file=paymentDocuments.attachment(invoice); }
            catch(error) { return await json(res,error.status||400,{error:error.message}); }
          } else {
            invoice.file=null;
          }
        }
        return await json(res,200,{invoice:invoice||null,items:await paymentDocuments.invoiceItems(db,purchaseId)});
      }
      await db.exec(res.submission ? 'SAVEPOINT operation' : 'BEGIN');
      try {
        await paymentDocuments.saveInvoice(db,purchaseId,actor,req.parsedBody,audit);
        await createCustodyReceipt(actor,{sourceType:'PURCHASE_INVOICE',sourceReference:String(purchaseId),action:'INVOICE_RECORDED',kilos:0,
          condition:'Invoice and deadline recorded',items:[{invoiceReference:req.parsedBody.invoiceReference,amount:req.parsedBody.invoiceAmount,dueDate:req.parsedBody.dueDate}]});
        await db.exec(res.submission ? 'RELEASE operation' : 'COMMIT');
        return await json(res,200,{ok:true});
      } catch(error) {
        await db.exec(res.submission ? 'ROLLBACK TO operation; RELEASE operation' : 'ROLLBACK');
        return await json(res,error.status||400,{error:error.message});
      }
    }
    if (req.method === "POST" && pathname === "/api/payments/batch") {
      const user = await requireUser(req, res, ["ACCOUNTANT"]);
      if (!user) return;
      const { purchaseRequestIds: ids, method, priceAdjustments } = req.parsedBody;
      const batchAmountInput = req.parsedBody.paid_amount;
      const validPrice = value => /^(?:\d+)(?:\.\d{1,2})?$/.test(String(value)) && Number.isFinite(Number(value)) && Number(value) <= 1000000;
      if (!Array.isArray(ids) || !ids.length || ids.length > 50 || ids.some(id => !Number.isSafeInteger(Number(id)) || Number(id) <= 0) || new Set(ids.map(Number)).size !== ids.length || !["CASH", "BANK", "GCASH"].includes(method) || !Array.isArray(priceAdjustments) || priceAdjustments.length < ids.length || priceAdjustments.length > 500 || priceAdjustments.some(line => !line || !ids.map(Number).includes(Number(line.invoice_id)) || (line.purchase_item_id !== null && (!Number.isSafeInteger(Number(line.purchase_item_id)) || Number(line.purchase_item_id) <= 0)) || !validPrice(line.original_price) || !validPrice(line.actual_paid_price) || (line.reason_for_change != null && !["Market Fluctuation", "Supplier Discount", "Correction"].includes(line.reason_for_change)))) return await json(res, 400, { error: "Each selected invoice needs valid item prices and any required price-change reason." });
      await db.exec(res.submission ? "SAVEPOINT operation" : "BEGIN");
      try {
        const invoices = await db.prepare(`SELECT pr.*, s.name AS supplier_name,
          COALESCE((SELECT SUM(amount) FROM payments WHERE purchase_request_id=pr.id AND status!='DECLINED'),0) AS payment_total,
          COALESCE((SELECT SUM(COALESCE(paid_amount, amount)) FROM payments WHERE purchase_request_id=pr.id AND status='RELEASED'),0) AS released_total
          FROM purchase_requests pr LEFT JOIN suppliers s ON s.id=pr.supplier_id
          WHERE pr.id IN (${ids.map(()=>'?').join(',')}) FOR UPDATE OF pr`).all(...ids.map(Number));
        if (invoices.length !== ids.length || !invoices[0].supplier_id || invoices.some(invoice => invoice.supplier_id !== invoices[0].supplier_id)) throw new Error("A batch must contain invoices from one supplier only.");
        invoices.sort((a, b) => ids.map(Number).indexOf(a.id) - ids.map(Number).indexOf(b.id));
        const validPaidAmount = /^(?:\d+)(?:\.\d{1,2})?$/.test(String(batchAmountInput)) && Number.isFinite(Number(batchAmountInput)) && Number(batchAmountInput) > 0;
        if (!validPaidAmount) throw new Error('Enter a valid positive payment amount.');
        let amountToAllocate = Math.round(Number(batchAmountInput) * 100) / 100;
        const payments = [];
        for (const invoice of invoices) {
          if (!PAYABLE_PURCHASE_STATUSES.includes(invoice.status)) throw new Error(`Invoice ${invoice.reference} is not ready for payment.`);
          const purchaseItems = await db.prepare(`SELECT pi.id, ${payableQuantity('pi')} AS quantity, pi.estimated_price AS original_price, pi.draft_price FROM purchase_items pi WHERE pi.purchase_request_id = ? ORDER BY pi.id`).all(invoice.id);
          const totalKilos = purchaseItems.reduce((sum, item) => sum + Number(item.quantity || 0), 0);
          const invoiceLines = priceAdjustments.filter(line => Number(line.invoice_id) === invoice.id);
          if (purchaseItems.length) {
            if (invoiceLines.length !== purchaseItems.length || invoiceLines.some(line => line.purchase_item_id == null) || new Set(invoiceLines.map(line => Number(line.purchase_item_id))).size !== purchaseItems.length) throw new Error(`Invoice ${invoice.reference} must include exactly one price for every purchase item.`);
          } else if (invoiceLines.length !== 1 || invoiceLines[0].purchase_item_id != null) throw new Error(`Invoice ${invoice.reference} needs one invoice-total price line.`);
          let actualInvoiceTotal = 0;
          const changedLines = [];
          for (const item of purchaseItems.length ? purchaseItems : [{ id: null, quantity: 1, original_price: invoice.total_estimate }]) {
            const line = invoiceLines.find(entry => purchaseItems.length ? Number(entry.purchase_item_id) === item.id : entry.purchase_item_id == null);
            if (!line || Math.abs(Number(line.original_price) - Number(item.original_price)) > 0.005) throw new Error(`The original PO price for ${invoice.reference} changed. Reload the invoice and review it again.`);
            const actualPrice = Number(line.actual_paid_price);
            const originalPrice = Number(item.original_price);
            const savedPrice = Number(item.draft_price ?? item.original_price);
            if (Math.abs(actualPrice - savedPrice) > 0.005) throw new Error('Save or approve the invoice price before submitting payment.');
            if (Math.abs(actualPrice - originalPrice) > 0.005 && !["Market Fluctuation", "Supplier Discount", "Correction"].includes(line.reason_for_change)) throw new Error(`A reason is required for the price change on ${invoice.reference}.`);
            if (Math.abs(actualPrice - originalPrice) <= 0.005 && line.reason_for_change != null) throw new Error(`Remove the price-change reason for unchanged items on ${invoice.reference}.`);
            actualInvoiceTotal += Number(item.quantity) * actualPrice;
            if (Math.abs(actualPrice - originalPrice) > 0.005) changedLines.push({ purchaseItemId: item.id, quantity: Number(item.quantity), originalPrice: Number(originalPrice.toFixed(2)), actualPrice: Number(actualPrice.toFixed(2)), reason: line.reason_for_change });
          }
          actualInvoiceTotal = Math.round(actualInvoiceTotal * 100) / 100;
          const remainingBefore = Math.max(0, Math.round((actualInvoiceTotal - Number(invoice.payment_total)) * 100) / 100);
          const amount = Math.min(remainingBefore, amountToAllocate);
          amountToAllocate = Math.round((amountToAllocate - amount) * 100) / 100;
          const limit = Number((actualInvoiceTotal * (1 + PAYMENT_ALLOWANCE_RATE)).toFixed(2));
          if (!amount) continue;
          if (Number(invoice.payment_total) + amount > limit + 0.005) throw new Error(`Invoice ${invoice.reference} exceeds its authorization limit.`);
          const reference = nextReference("PAY");
          const result = await db.prepare(`INSERT INTO payments (reference,purchase_request_id,amount,paid_amount,method,status,prepared_by,approved_by,released_by,created_at,approved_at,released_at)
            VALUES (?,?,?,?,?, 'PENDING_APPROVAL',?,?,?,?,?,?)`).run(reference,invoice.id,amount,0,method,user.id,null,null,now(),null,null);
          const remaining = Math.max(0, Math.round((actualInvoiceTotal - Number(invoice.payment_total) - amount) * 100) / 100);

          for (const line of changedLines) {
            await db.prepare(`INSERT INTO payment_price_adjustments (payment_id,purchase_request_id,purchase_item_id,original_price,actual_paid_price,reason_for_change,actor_id,created_at)
              VALUES (?,?,?,?,?,?,?,?)`).run(result.lastInsertRowid,invoice.id,line.purchaseItemId,line.originalPrice,line.actualPrice,line.reason,user.id,now());
            await audit(user,"PAYMENT_PRICE_RECONCILED","payment",result.lastInsertRowid,{reference,purchaseReference:invoice.reference,purchaseItemId:line.purchaseItemId,quantity:line.quantity,originalPrice:line.originalPrice,actualPaidPrice:line.actualPrice,message:`Prepared ₱${line.actualPrice.toFixed(2)} (Price adjusted from ₱${line.originalPrice.toFixed(2)})`,reasonForChange:line.reason});
          }
          await audit(user,"PAYMENT_PREPARED","payment",result.lastInsertRowid,{reference,amount,method,batch:true,totalKilos});

          await createCustodyReceipt(user,{sourceType:"PAYMENT",sourceReference:reference,action:"PAYMENT_PREPARED",kilos:totalKilos,condition:"Awaiting approval"});
          payments.push({ ...await db.prepare("SELECT * FROM payments WHERE id = ?").get(result.lastInsertRowid), remaining_balance: remaining });
        }
        if (amountToAllocate > 0.005) throw new Error('Payment amount exceeds the selected invoices’ remaining balances.');
        await db.exec(res.submission ? "RELEASE operation" : "COMMIT");
        return await json(res, 201, { payments });
      } catch (error) {
        if (res.submission) { await db.exec("ROLLBACK TO operation; RELEASE operation"); res.submission = null; }
        else await db.exec("ROLLBACK");
        return await json(res, 409, { error: error.message });
      }
    }
    if (req.method === "POST" && pathname === "/api/payments") {
      const user = await requireUser(req, res, ["ACCOUNTANT"]);
      if (!user) return;
      const body = req.parsedBody;
      const purchase = await db.prepare("SELECT * FROM purchase_requests WHERE id = ?").get(Number(body.purchaseRequestId));
      const amount = Number(body.amount);
      if (!purchase || !Number.isFinite(amount) || amount < 0 || !["CASH", "BANK", "GCASH"].includes(body.method)) return await json(res, 400, { error: "Valid purchase, amount, and payment method are required." });
      if (!PAYABLE_PURCHASE_STATUSES.includes(purchase.status)) return await json(res, 409, { error: "The purchase must be approved before a payment can be recorded." });
      const purpose=body.paymentPurpose||'LEGACY';
      if (!['LEGACY','ADVANCE','INVOICE'].includes(purpose)) return await json(res,400,{error:'Choose advance or invoice payment.'});
      let deadline=null;
      if (purpose!=='LEGACY') {
        if (amount<=0) return await json(res,400,{error:'Enter a positive payment amount.'});
        try { deadline=paymentDocuments.date(body.dueDate); } catch(error) { return await json(res,400,{error:error.message}); }
        if (purpose==='ADVANCE' && body.method!=='CASH') return await json(res,400,{error:'Cash advances must use the Cash payment method.'});
        if (purpose==='INVOICE' && !await db.prepare("SELECT purchase_request_id FROM purchase_invoices WHERE purchase_request_id=? AND file<>''").get(purchase.id)) return await json(res,400,{error:'Record the digital invoice for this purchase before its invoice payment.'});
      }
      const paidTotal = (await db.prepare("SELECT COALESCE(SUM(amount), 0) AS total FROM payments WHERE purchase_request_id = ? AND status!='DECLINED'").get(purchase.id)).total;
      const receivedCap=purpose==='ADVANCE'?null:await receivedPaymentCap(db,purchase.id);
      if(receivedCap!==null && paidTotal+amount>receivedCap+0.005)return await json(res,409,{error:'Payment exceeds the accepted delivery value. Reconcile rejected or reversed deliveries before paying.'});
      const authorizationLimit = Number((purchase.total_estimate * (1 + PAYMENT_ALLOWANCE_RATE)).toFixed(2));
      if (paidTotal + amount > authorizationLimit + 0.005) return await json(res, 409, { error: `Payment exceeds the authorized purchase amount, including the 5% allowance of ${authorizationLimit.toFixed(2)}.` });
      const reference = nextReference("PAY");
      const result = await db.prepare(`
        INSERT INTO payments (reference, purchase_request_id, amount, method, status, prepared_by, proof_photo, created_at)
        VALUES (?, ?, ?, ?, 'APPROVED', ?, ?, ?)
      `).run(reference, purchase.id, amount, body.method, user.id, body.proofPhoto || null, now());
      await db.prepare('UPDATE payments SET payment_purpose=?,due_date=? WHERE id=?').run(purpose,deadline,result.lastInsertRowid);
      await audit(user, "PAYMENT_PREPARED", "payment", result.lastInsertRowid, { reference, amount, method: body.method,purpose,dueDate:deadline });
      if(purpose!=='LEGACY') await createCustodyReceipt(user,{sourceType:'PAYMENT',sourceReference:reference,
        action:purpose==='ADVANCE'?'CASH_ADVANCE_PREPARED':'INVOICE_PAYMENT_PREPARED',kilos:0,
        condition:purpose==='ADVANCE'?'Cash advance · invoice may follow':'Invoice payment',items:[{amount,method:body.method,dueDate:deadline,purchaseReference:purchase.reference}]});
      return await json(res, 201, { payment: await db.prepare("SELECT * FROM payments WHERE id = ?").get(result.lastInsertRowid) });
    }
    const paymentAction = pathname.match(/^\/api\/payments\/(\d+)\/(approve|decline|release)$/);
    if (req.method === "POST" && paymentAction) {
      const user = await requireUser(req, res, ["MANAGER", "OWNER", "ACCOUNTANT"]);
      if (!user) return;
      const paymentId = Number(paymentAction[1]);
      const payment = await db.prepare("SELECT * FROM payments WHERE id = ?").get(paymentId);
      if (!payment) return await json(res, 404, { error: "Payment not found." });
      await db.exec(res.submission ? "SAVEPOINT operation" : "BEGIN");
      try {
      if (paymentAction[2] === "decline") {
        if (!["MANAGER", "OWNER"].includes(user.role) || payment.prepared_by === user.id) return await json(res, 403, { error: "Another Manager or Owner must review this payment." });
        if (payment.status !== "PENDING_APPROVAL") return await json(res, 409, { error: "Only pending payments can be declined." });
        await db.prepare("UPDATE payments SET status = 'DECLINED' WHERE id = ?").run(paymentId);
        await audit(user, "PAYMENT_DECLINED", "payment", paymentId, { reference: payment.reference });
      } else if (paymentAction[2] === "approve") {
        if (payment.status !== "PENDING_APPROVAL") return await json(res, 409, { error: "This payment has already been reviewed." });
        if (!["MANAGER", "OWNER"].includes(user.role)) return await json(res, 403, { error: "Only Manager or Owner can approve payments." });
        if (payment.prepared_by === user.id) return await json(res, 403, { error: "Maker-checker rule: the preparer cannot approve this payment." });
        await db.prepare("UPDATE payments SET status = 'APPROVED', approved_by = ?, approved_at = ? WHERE id = ?").run(user.id, now(), paymentId);
        await audit(user, "PAYMENT_APPROVED", "payment", paymentId, { reference: payment.reference });
      } else {
        if (user.role !== "ACCOUNTANT") return await json(res, 403, { error: "Only the Accountant can release an approved payment." });
        if (payment.status !== "APPROVED") return await json(res, 409, { error: "Payment must be approved before release." });
        const receivedCap=payment.payment_purpose==='ADVANCE'?null:await receivedPaymentCap(db,payment.purchase_request_id);
        if(receivedCap!==null) {
          const released=await db.prepare("SELECT COALESCE(SUM(COALESCE(paid_amount,amount)),0) AS total FROM payments WHERE purchase_request_id=? AND status='RELEASED'").get(payment.purchase_request_id);
          if(Number(released.total)+Number(payment.amount)>receivedCap+0.005)return await json(res,409,{error:'Accepted delivery quantities changed. Reconcile this payment before release.'});
        }
        const releasedAt = now();
        await db.prepare("UPDATE payments SET status = 'RELEASED', paid_amount = amount, released_by = ?, released_at = ? WHERE id = ?").run(user.id, releasedAt, paymentId);
        const invoice = await db.prepare(`SELECT pr.reference, pr.due_date, COALESCE((SELECT SUM(${payableQuantity('settlement_pi')} * COALESCE(settlement_pi.draft_price,settlement_pi.estimated_price)) FROM purchase_items settlement_pi WHERE settlement_pi.purchase_request_id=pr.id),pr.total_estimate) AS total_estimate, COALESCE((SELECT SUM(COALESCE(paid_amount, amount)) FROM payments WHERE purchase_request_id = pr.id AND status = 'RELEASED'),0) AS paid_total FROM purchase_requests pr WHERE pr.id = ?`).get(payment.purchase_request_id);
        const remaining = Math.max(0, Math.round((Number(invoice.total_estimate) - Number(invoice.paid_total)) * 100) / 100);
        await db.prepare("UPDATE purchase_requests SET status = ? WHERE id = ?").run(remaining > 0 ? 'PARTIAL' : 'PAID', payment.purchase_request_id);
        if (payment.payment_purpose !== 'ADVANCE' && !await db.prepare("SELECT 1 FROM purchase_invoices WHERE purchase_request_id = ?").get(payment.purchase_request_id)) {
          const lines = await db.prepare(`
            SELECT pi.stock_item_id, s.unit, SUM(${payableQuantity('pi')}) AS quantity,
              ROUND((SUM(${payableQuantity('pi')} * pi.estimated_price) / NULLIF(SUM(${payableQuantity('pi')}),0))::numeric, 4) AS estimated_unit_price,
              ROUND((SUM(${payableQuantity('pi')} * COALESCE(pi.draft_price, (SELECT adjustment.actual_paid_price FROM payment_price_adjustments adjustment WHERE adjustment.purchase_item_id = pi.id ORDER BY adjustment.id DESC LIMIT 1), pi.estimated_price)) / NULLIF(SUM(${payableQuantity('pi')}),0))::numeric, 2) AS actual_unit_price
            FROM purchase_items pi JOIN stock_items s ON s.id = pi.stock_item_id
            WHERE pi.purchase_request_id = ? AND ${payableQuantity('pi')} > 0
            GROUP BY pi.stock_item_id, s.unit
          `).all(payment.purchase_request_id);
          const totalActual = Math.round(lines.reduce((sum, line) => sum + Math.round(Number(line.quantity) * Number(line.actual_unit_price) * 100), 0)) / 100;
          if (lines.length && totalActual > 0) {
            const cebuDate = (await db.prepare("SELECT (?::timestamptz AT TIME ZONE 'Asia/Manila')::date::text AS d, to_char(?::timestamptz AT TIME ZONE 'Asia/Manila', 'HH24:MI:SS') AS t").get(releasedAt, releasedAt));
            await db.prepare(`INSERT INTO purchase_invoices (purchase_request_id, reference, amount, due_date, file, filename, recorded_by, updated_at, invoice_date, adjustment, invoice_time)
              VALUES (?, ?, ?, COALESCE(?::date, ?::date), '', 'reconciled-payment', ?, ?, ?::date, 0, ?::time)`).run(
              payment.purchase_request_id, invoice.reference, totalActual, invoice.due_date || null, cebuDate.d, user.id, releasedAt, cebuDate.d, cebuDate.t
            );
            const addInvoiceLine = await db.prepare("INSERT INTO purchase_invoice_items (purchase_request_id, stock_item_id, unit, quantity, estimated_unit_price, actual_unit_price) VALUES (?, ?, ?, ?, ?, ?)");
            for (const line of lines) await addInvoiceLine.run(payment.purchase_request_id, line.stock_item_id, line.unit, line.quantity, line.estimated_unit_price, line.actual_unit_price);
          }
        }
        await audit(user, "PAYMENT_RELEASED", "payment", paymentId, { reference: payment.reference });
        await createCustodyReceipt(user, { sourceType: "PAYMENT", sourceReference: payment.reference, action: "PAYMENT_RELEASED", kilos: 0, condition: payment.method });
      }
      await db.exec(res.submission ? "RELEASE operation" : "COMMIT");
      return await json(res, 200, { payment: await db.prepare("SELECT * FROM payments WHERE id = ?").get(paymentId) });
      } catch(error) {
        await db.exec(res.submission ? "ROLLBACK TO operation; RELEASE operation" : "ROLLBACK");
        throw error;
      }
    }
    if (req.method === "POST" && pathname === "/api/bookings") {
      const user = await requireUser(req, res, ["MANAGER", "OWNER"]);
      if (!user) return;
      const body = req.parsedBody;
      const headcount = Number(body.headcount);
      const discount = Number(body.discount || 0);
      if (!body.customerName || !body.serviceDate || !Number.isInteger(headcount) || headcount <= 0 || discount < 0) return await json(res, 400, { error: "Customer, service date, headcount, and valid discount are required." });
      const reference = nextReference("BOOK");
      const result = await db.prepare(`
        INSERT INTO bookings (reference, customer_name, headcount, service_date, discount, created_by, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(reference, body.customerName, headcount, body.serviceDate, discount, user.id, now());
      await audit(user, "BOOKING_CREATED", "booking", result.lastInsertRowid, { reference, headcount, discount });
      return await json(res, 201, { booking: await db.prepare("SELECT * FROM bookings WHERE id = ?").get(result.lastInsertRowid) });
    }
    if (req.method === "GET" && pathname === "/api/bookings") {
      const user = await requireUser(req, res);
      if (!user) return;
      return await json(res, 200, { bookings: await db.prepare(`
        SELECT b.*, u.name AS created_by_name
        FROM bookings b JOIN users u ON u.id = b.created_by
        ORDER BY b.service_date, b.id DESC LIMIT 100
      `).all() });
    }
    const requestApproval = pathname.match(/^\/api\/requests\/(\d+)\/(approve|decline|return|cancel|reserve|received)$/);
    if (req.method === "POST" && requestApproval) {
      const user = await requireUser(req, res, ["MANAGER", "OWNER"]);
      if (!user) return;
      const requestId = Number(requestApproval[1]);
      const action = requestApproval[2];
      const request = await db.prepare("SELECT * FROM requests WHERE id = ?").get(requestId);
      if (!request) return await json(res, 404, { error: "Request not found." });
      if (request.replenishment_stock_item_id && action === 'approve') {
        if (request.status !== 'DRAFT') return await json(res,409,{error:'This replenishment request has already been reviewed.'});
        await db.exec(res.submission ? 'SAVEPOINT operation' : 'BEGIN');
        try {
          const purchaseId=await replenishment.approve(db,request,user,req.parsedBody||{},audit);
          const purchase=await db.prepare('SELECT reference FROM purchase_requests WHERE id=?').get(purchaseId);
          await createCustodyReceipt(user,{sourceType:'PURCHASE_REQUEST',sourceReference:purchase.reference,action:'PURCHASE_APPROVED',kilos:0,condition:'Approved · awaiting Hermes connection'});
          await db.exec(res.submission ? 'RELEASE operation' : 'COMMIT');
          return await json(res,200,{request:await db.prepare('SELECT * FROM requests WHERE id=?').get(requestId),purchaseId});
        } catch(error) {
          await db.exec(res.submission ? 'ROLLBACK TO operation; RELEASE operation' : 'ROLLBACK');
          return await json(res,error.status||400,{error:error.message});
        }
      }
      if (action === "received") {
        if (request.status !== "PENDING_FULFILLMENT") return await json(res, 409, { error: "Only fulfilled requests can be marked received." });
        await db.exec(res.submission ? "SAVEPOINT operation" : "BEGIN");
        try {
          const reqItems = await db.prepare("SELECT stock_item_id, kilos FROM request_items WHERE request_id = ?").all(requestId);
          for (const item of reqItems) {
            await db.prepare("UPDATE stock_items SET reserved = GREATEST(0, reserved - ?) WHERE id = ?").run(item.kilos, item.stock_item_id);
          }
          await db.prepare("UPDATE requests SET status = 'RECEIVED', received_by = ?, received_at = ? WHERE id = ?").run(user.id, now(), requestId);
          await audit(user, "REQUEST_RECEIVED", "request", requestId, { reference: request.reference });
          await db.exec(res.submission ? "RELEASE operation" : "COMMIT");
        } catch (error) {
          await db.exec(res.submission ? "ROLLBACK TO operation; RELEASE operation" : "ROLLBACK");
          throw error;
        }
        return await json(res, 200, { request: await db.prepare("SELECT * FROM requests WHERE id = ?").get(requestId) });
      }
      if (["cancel", "decline", "return", "approve"].includes(action) && request.status !== "DRAFT") return await json(res, 409, { error: "This request has progressed. Refresh to see its current status." });
      if (action === "reserve" && request.status !== "APPROVED") return await json(res, 409, { error: "Only approved requests can be reserved once." });
      if (action === "approve" && !["MANAGER", "OWNER"].includes(user.role)) return await json(res, 403, { error: "Only Manager or Owner can approve requests." });
      if (action === "reserve") {
        const items = await db.prepare("SELECT * FROM request_items WHERE request_id = ?").all(requestId);
        await db.exec(res.submission ? "SAVEPOINT operation" : "BEGIN");
        try {
          for (const item of items) {
            const stock = await db.prepare("SELECT * FROM stock_items WHERE id = ?").get(item.stock_item_id);
            if (!tracksStock(stock.name)) continue;
            const available = stock.on_hand - stock.reserved;
            const reserved = Math.min(available, item.kilos);
            if (reserved > 0) await db.prepare("UPDATE stock_items SET reserved = reserved + ? WHERE id = ?").run(reserved, stock.id);
            if (reserved < item.kilos) await createAlert("LOW / OUT OF STOCK", `${stock.name}: ${item.kilos - reserved} kg shortage for ${request.reference}`, "MANAGER", request.reference, user);
          }
          await db.prepare("UPDATE requests SET status = 'PENDING_FULFILLMENT' WHERE id = ?").run(requestId);
          await audit(user, "REQUEST_RESERVED", "request", requestId, { reference: request.reference });
          await db.exec(res.submission ? "RELEASE operation" : "COMMIT");
        } catch (error) {
          await db.exec(res.submission ? "ROLLBACK TO operation; RELEASE operation" : "ROLLBACK");
          throw error;
        }
        return await json(res, 200, { request: await db.prepare("SELECT * FROM requests WHERE id = ?").get(requestId) });
      }
      const nextStatus = action === "approve" ? "APPROVED" : action === "decline" ? "DECLINED" : action === "return" ? "RETURNED" : "CANCELLED";
      const approvedAt = action === "approve" ? now() : null;
      await db.exec(res.submission ? "SAVEPOINT operation" : "BEGIN");
      try {
        await db.prepare("UPDATE requests SET status = ?, approved_by = ?, approved_at = ? WHERE id = ?").run(nextStatus, action === "approve" ? user.id : null, approvedAt, requestId);
        if (action === "approve") {
          const purchase=await require('./request-purchase').ensureRequestPurchase(db,requestId,nextReference('PO'),approvedAt);
          if(purchase.created)await createCustodyReceipt(user,{sourceType:'PURCHASE_REQUEST',sourceReference:purchase.reference,action:'PURCHASE_APPROVED',kilos:0,condition:'APPROVED'});
        }
        await audit(user, `REQUEST_${action.toUpperCase()}`, "request", requestId, { reference: request.reference });
        await db.exec(res.submission ? "RELEASE operation" : "COMMIT");
      } catch (error) {
        await db.exec(res.submission ? "ROLLBACK TO operation; RELEASE operation" : "ROLLBACK");
        throw error;
      }
      return await json(res, 200, { request: await db.prepare("SELECT * FROM requests WHERE id = ?").get(requestId) });
    }
    if (req.method === "POST" && pathname === "/api/inventory/reserve") {
      const user = await requireUser(req, res, ["MANAGER", "OWNER"]);
      if (!user) return;
      const items = Array.isArray(req.parsedBody?.items) ? req.parsedBody.items : [];
      if (!items.length) return await json(res, 400, { error: "Select at least one item to reserve." });
      await db.exec(res.submission ? "SAVEPOINT operation" : "BEGIN");
      try {
        for (const entry of items) {
          const stockItemId = Number(entry.stockItemId);
          const qty = Number(entry.quantity);
          if (!stockItemId || !(qty > 0)) throw Object.assign(new Error("Invalid item or quantity."), { status: 400 });
          const stock = await db.prepare("SELECT * FROM stock_items WHERE id = ? AND item_type = 'RAW'").get(stockItemId);
          if (!stock) throw Object.assign(new Error("Stock item not found."), { status: 404 });
          const available = Number(stock.on_hand) - Number(stock.reserved);
          if (qty > available) throw Object.assign(new Error(`Insufficient available stock for ${stock.name} (${available} ${stock.unit} available).`), { status: 400 });
          await db.prepare("UPDATE stock_items SET reserved = reserved + ? WHERE id = ?").run(qty, stock.id);
          await audit(user, "STOCK_RESERVED", "stock_item", stock.id, { name: stock.name, quantity: qty });
        }
        await db.exec(res.submission ? "RELEASE operation" : "COMMIT");
        return await json(res, 200, { ok: true, reservedCount: items.length });
      } catch (error) {
        await db.exec(res.submission ? "ROLLBACK TO operation; RELEASE operation" : "ROLLBACK");
        return await json(res, error.status || 400, { error: error.message });
      }
    }
    if (req.method === 'GET' && pathname === '/api/deliveries/pending-orders') {
      if (!await requireUser(req,res,['KITCHEN','MANAGER','OWNER'])) return;
      return await json(res,200,{ items:await require('./delivery-orders').pending(db) });
    }
    if (req.method === "GET" && pathname === "/api/deliveries") {
      const user = await requireUser(req, res, ["ACCOUNTANT"]);
      if (!user) return;
      const deliveries = await db.prepare(`
        SELECT d.reference, d.supplier_name, d.status, d.created_at,
          receiver.name AS received_by_name, item.name AS item_name,
          di.ordered_kilos, di.accepted_kilos, di.rejected_kilos, di.condition
        FROM deliveries d
        JOIN users receiver ON receiver.id = d.received_by AND receiver.role = 'KITCHEN'
        JOIN delivery_items di ON di.delivery_id = d.id
        JOIN stock_items item ON item.id = di.stock_item_id
        WHERE d.status IN ('RECEIVED', 'REVERSED')
        ORDER BY d.created_at DESC, d.id DESC, item.name
      `).all();
      return await json(res, 200, { deliveries });
    }
    if (req.method === "POST" && pathname === "/api/deliveries") {
      const user = await requireUser(req, res, ["KITCHEN", "MANAGER", "OWNER"]);
      if (!user) return;
      const body = req.parsedBody;
      if (!Array.isArray(body.items) || !body.items.length) return await json(res, 400, { error: "At least one food item is required." });
      const linkedPurchaseId=body.purchaseRequestId ? Number(body.purchaseRequestId) : null;
      if (body.purchaseRequestId && (!Number.isSafeInteger(linkedPurchaseId) || linkedPurchaseId<=0)) return await json(res,400,{error:'Choose an approved purchase order.'});
      const entries = body.items.map((entry) => ({
        stockItemId: Number(entry.stockItemId),
        category: entry.category,
        name: typeof entry.name === "string" ? entry.name.trim().replace(/\s+/g, " ") : "",
        kilos: Number(entry.kilos),
        acceptedKilos: Number(entry.acceptedKilos ?? entry.kilos),
        rejectedKilos: Number(entry.rejectedKilos ?? 0),
        // Optional price paid per unit on this delivery. Null or omitted leaves the item's price alone.
        unitPrice: entry.unitPrice === undefined || entry.unitPrice === null || entry.unitPrice === "" ? null : Number(entry.unitPrice)

      }));
      if (!entries.every((item) => (Number.isInteger(item.stockItemId) && item.stockItemId > 0 || item.name.length > 0 && item.name.length <= 100) && [item.kilos, item.acceptedKilos, item.rejectedKilos].every(Number.isFinite) && item.kilos > 0 && item.acceptedKilos >= 0 && item.rejectedKilos >= 0 && item.acceptedKilos + item.rejectedKilos <= item.kilos)) return await json(res, 400, { error: "A valid food and positive ordered kilos are required; accepted and rejected totals cannot exceed ordered kilos." });
      if (entries.some(item => item.category !== undefined && !buckets.includes(item.category))) return await json(res, 400, { error: "A valid inventory bucket is required." });
      if (entries.some(item => item.unitPrice !== null && (!/^\d+(\.\d{1,2})?$/.test(String(item.unitPrice)) || !Number.isSafeInteger(Math.round(item.unitPrice * 100)) || item.unitPrice >= 1e14))) return await json(res, 400, { error: "Each unit price must be a valid nonnegative amount with up to 2 decimal places." });
      const reference = nextReference("DR");
      await db.exec(res.submission ? "SAVEPOINT operation" : "BEGIN");
      try {
        if (linkedPurchaseId && !await db.prepare("SELECT id FROM purchase_requests WHERE id=? AND status IN ('APPROVED','PENDING_PAYMENT','PARTIAL','PAID') FOR UPDATE").get(linkedPurchaseId)) throw Object.assign(new Error('Choose an approved purchase order.'),{status:400});
        const seen = new Set();
        const items = [];
        for (const entry of entries) {
          let stock = entry.stockItemId > 0
            ? await db.prepare("SELECT id, name, category, item_type, usual_price FROM stock_items WHERE id = ?").get(entry.stockItemId)
            : await db.prepare("SELECT id, name, category, item_type, usual_price FROM stock_items WHERE lower(name) = lower(?)").get(entry.name);
          if (stock?.item_type === 'DISH') throw new Error('A valid raw material is required; prepared dishes cannot be received as raw stock.');
          if (stock && await db.prepare("SELECT 1 FROM inventory_preferences WHERE stock_item_id = ? AND removed = 1").get(stock.id)) throw new Error("A valid active item is required. Restore the removed item in Manage inventory first.");
          if (!stock && entry.stockItemId > 0) throw new Error("A valid stock item is required. Refresh the food list.");
          if (!stock) {
            const added = await db.prepare("INSERT INTO stock_items (name, category) VALUES (?, ?) ").run(entry.name, tracksStock(entry.name) ? (entry.category || RAW_FOOD) : GROCERY);
            stock = { id: Number(added.lastInsertRowid), name: entry.name };
            await audit(user, "FOOD_ADDED", "stock_item", stock.id, { name: stock.name });
          }
          if (entry.category !== undefined || !tracksStock(stock.name)) {
            stock.category = tracksStock(stock.name) ? entry.category : GROCERY;
            await db.prepare("UPDATE stock_items SET category = ? WHERE id = ?").run(stock.category, stock.id);
          }
          if (seen.has(stock.id)) throw new Error("A valid delivery must list each food once. Combine duplicate rows.");
          seen.add(stock.id);
          items.push({ ...entry, stockItemId: stock.id, name: stock.name });
        }
        let invoice = null;
        const routedSupplierId=await require('./supplier-routing').supplierForItems(db,items,null);
        const routedSupplier=routedSupplierId ? await db.prepare('SELECT name FROM suppliers WHERE id=?').get(routedSupplierId) : null;
        const supplierName = routedSupplier?.name || (typeof body.supplierName === 'string' ? body.supplierName.trim().replace(/\s+/g, ' ') : '');
        const invoiceLines = [];
        for (const item of items) {
          if (item.acceptedKilos <= 0) continue;
          const stock = await db.prepare('SELECT usual_price FROM stock_items WHERE id=?').get(item.stockItemId);
          invoiceLines.push({ ...item, invoicePrice: item.unitPrice ?? Number(stock.usual_price || 0) });
        }
        if (!linkedPurchaseId && supplierName && invoiceLines.length && invoiceLines.every(item => item.invoicePrice > 0)) {
          if (supplierName.length > 160) throw new Error('Supplier name must be 160 characters or fewer.');
          let supplier = await db.prepare('SELECT id FROM suppliers WHERE active=1 AND lower(btrim(name))=lower(?) ORDER BY id LIMIT 1').get(supplierName);
          if (!supplier) supplier = await db.prepare("INSERT INTO suppliers (name,source_type,active) VALUES (?,'SUPPLIER',1) RETURNING id").get(supplierName);
          const total = Math.round(invoiceLines.reduce((sum,item) => sum + item.acceptedKilos * item.invoicePrice, 0) * 100) / 100;
          const createdNow = now();
          invoice = await db.prepare(`INSERT INTO purchase_requests (reference,supplier_id,status,total_estimate,prepared_by,approved_by,created_at,approved_at,due_date,invoice_description)
            VALUES (?,?,'PENDING_PAYMENT',?,?,?,?,?,CURRENT_DATE + 14,?) RETURNING *`).get(nextReference('INV'),supplier.id,total,user.id,user.id,createdNow,createdNow,'Delivery '+reference);
          for (const item of invoiceLines) await db.prepare('INSERT INTO purchase_items (purchase_request_id,stock_item_id,kilos,estimated_price) VALUES (?,?,?,?)').run(invoice.id,item.stockItemId,item.acceptedKilos,item.invoicePrice);
        }
        const delivery = await db.prepare(`
          INSERT INTO deliveries (reference, supplier_name, status, eta, receipt_photo, notes, received_by, created_at)
          VALUES (?, ?, 'RECEIVED', ?, ?, ?, ?, ?)
        `).run(reference, supplierName || "Unspecified supplier", body.eta || null, body.photoPath || null, body.notes || null, user.id, now());
        if (invoice) await db.prepare('UPDATE deliveries SET purchase_request_id=? WHERE id=?').run(invoice.id,delivery.lastInsertRowid);
        if (linkedPurchaseId) {
          for (const item of items) {
            const ordered=await db.prepare('SELECT SUM(kilos) AS quantity FROM purchase_items WHERE purchase_request_id=? AND stock_item_id=?').get(linkedPurchaseId,item.stockItemId);
            const received=await db.prepare(`SELECT COALESCE(SUM(di.accepted_kilos),0) AS quantity FROM delivery_items di JOIN deliveries d ON d.id=di.delivery_id
              WHERE d.purchase_request_id=? AND di.stock_item_id=? AND NOT EXISTS(SELECT 1 FROM custody_receipts c JOIN reversals r ON r.receipt_id=c.id WHERE c.source_type='DELIVERY' AND c.source_reference=d.reference)`).get(linkedPurchaseId,item.stockItemId);
            if (!ordered?.quantity || Number(received.quantity)+item.acceptedKilos>Number(ordered.quantity)+1e-8) throw Object.assign(new Error('Accepted quantity exceeds the remaining quantity on the selected purchase order.'),{status:400});
          }
          await db.prepare('UPDATE deliveries SET purchase_request_id=? WHERE id=?').run(linkedPurchaseId,delivery.lastInsertRowid);
          if (supplierName) {
            if (supplierName.length > 160) throw new Error('Supplier name must be 160 characters or fewer.');
            const linkedPo = await db.prepare('SELECT supplier_id, status FROM purchase_requests WHERE id=?').get(linkedPurchaseId);
            if (linkedPo && !linkedPo.supplier_id) {
              let supplier = await db.prepare('SELECT id FROM suppliers WHERE active=1 AND lower(btrim(name))=lower(?) ORDER BY id LIMIT 1').get(supplierName);
              if (!supplier) supplier = await db.prepare("INSERT INTO suppliers (name,source_type,active) VALUES (?,'SUPPLIER',1) RETURNING id").get(supplierName);
              await db.prepare("UPDATE purchase_requests SET supplier_id=?, due_date=COALESCE(due_date, CURRENT_DATE + 14), status=CASE WHEN status='APPROVED' THEN 'PENDING_PAYMENT' ELSE status END WHERE id=?").run(supplier.id, linkedPurchaseId);
            } else {
              await db.prepare("UPDATE purchase_requests SET due_date=COALESCE(due_date, CURRENT_DATE + 14), status=CASE WHEN status='APPROVED' THEN 'PENDING_PAYMENT' ELSE status END WHERE id=?").run(linkedPurchaseId);
            }
          }
        }
        const addItem = await db.prepare(`
          INSERT INTO delivery_items (delivery_id, stock_item_id, ordered_kilos, accepted_kilos, rejected_kilos, condition)
          VALUES (?, ?, ?, ?, ?, ?)
        `);
        for (const item of items) {
          const condition = item.rejectedKilos > 0 ? "PARTIAL / REJECTED" : "ACCEPTED";
          await addItem.run(delivery.lastInsertRowid, item.stockItemId, item.kilos, item.acceptedKilos, item.rejectedKilos, condition);
          if (item.acceptedKilos > 0 && tracksStock(item.name)) {
            await db.prepare("UPDATE stock_items SET on_hand = on_hand + ? WHERE id = ?").run(item.acceptedKilos, item.stockItemId);
            await db.prepare(`
              INSERT INTO inventory_ledger (stock_item_id, action, kilos, reference, actor_id, created_at)
              VALUES (?, 'RECEIPT_ACCEPTED', ?, ?, ?, ?)
            `).run(item.stockItemId, item.acceptedKilos, reference, user.id, now());
            // A price reflects only the kilos actually accepted, and is recorded only when
            // the caller sent one. Both writes share the delivery's transaction above.
            if (item.unitPrice !== null) {
              await db.prepare("UPDATE stock_items SET current_price = ?, price_updated_at = ? WHERE id = ?").run(item.unitPrice, now(), item.stockItemId);
              await db.prepare(`INSERT INTO item_price_history
                (stock_item_id, price, effective_date, source, delivery_id, changed_by, note, created_at)
                VALUES (?, ?, (SELECT (created_at AT TIME ZONE 'Asia/Manila')::date FROM deliveries WHERE id = ?), 'PURCHASE', ?, ?, ?, ?)`)
                .run(item.stockItemId, item.unitPrice, delivery.lastInsertRowid, delivery.lastInsertRowid, user.id, `Delivery ${reference}`, now());
            }
          }
        }
        if(linkedPurchaseId)await db.prepare(`UPDATE purchase_requests p SET status='PARTIAL'
          WHERE p.id=? AND p.status='PAID' AND COALESCE((SELECT SUM(${payableQuantity('received_pi')} * COALESCE(received_pi.draft_price,received_pi.estimated_price))
            FROM purchase_items received_pi WHERE received_pi.purchase_request_id=p.id),0) >
            COALESCE((SELECT SUM(COALESCE(paid_amount,amount)) FROM payments WHERE purchase_request_id=p.id AND status='RELEASED'),0)+0.005`).run(linkedPurchaseId);
        const receipt = await createCustodyReceipt(user, {
          sourceType: "DELIVERY",
          deviceId: body.deviceId,
          sourceReference: reference,
          action: "DELIVERY_RECEIVED",
          items: items.map((item) => ({ stockItemId: item.stockItemId, name: item.name, orderedKilos: item.kilos, acceptedKilos: item.acceptedKilos, rejectedKilos: item.rejectedKilos })),
          kilos: items.reduce((sum, item) => sum + item.acceptedKilos, 0),
          condition: items.some((item) => item.rejectedKilos > 0) ? "PARTIAL / REJECTED" : "ACCEPTED",
          photoPath: body.photoPath || null
        });
        if (items.some((item) => item.rejectedKilos > 0)) await createAlert("PARTIAL / REJECTED", `Delivery ${reference} has rejected or missing kilos.`, "MANAGER", reference, user);
        await db.prepare("INSERT INTO reversible_entries (receipt_id, source_type, source_reference) VALUES (?, ?, ?)").run(receipt.id, receipt.source_type, receipt.source_reference);
        await audit(user, "DELIVERY_RECEIVED", "delivery", delivery.lastInsertRowid, { reference });
        if (linkedPurchaseId) {
          const linkedPo = await db.prepare("SELECT request_id FROM purchase_requests WHERE id = ?").get(linkedPurchaseId);
          if (linkedPo?.request_id) {
            const unreceived = await db.prepare(`
              SELECT 1 FROM (SELECT stock_item_id, SUM(kilos) AS qty FROM purchase_items WHERE purchase_request_id = ? GROUP BY stock_item_id) o
              WHERE o.qty - COALESCE((SELECT SUM(di.accepted_kilos) FROM delivery_items di JOIN deliveries d ON d.id = di.delivery_id
                WHERE d.purchase_request_id = ? AND di.stock_item_id = o.stock_item_id AND d.status = 'RECEIVED'
                AND NOT EXISTS (SELECT 1 FROM custody_receipts c JOIN reversals r ON r.receipt_id = c.id WHERE c.source_type = 'DELIVERY' AND c.source_reference = d.reference)), 0) > 1e-8
            `).get(linkedPurchaseId, linkedPurchaseId);
            if (!unreceived) {
              const linkedReq = await db.prepare("SELECT id, reference, status FROM requests WHERE id = ?").get(linkedPo.request_id);
              if (linkedReq && ['APPROVED', 'PENDING_FULFILLMENT', 'ORDERED'].includes(linkedReq.status)) {
                if (linkedReq.status === 'PENDING_FULFILLMENT') {
                  const reqItems = await db.prepare("SELECT stock_item_id, kilos FROM request_items WHERE request_id = ?").all(linkedReq.id);
                  for (const rItem of reqItems) await db.prepare("UPDATE stock_items SET reserved = GREATEST(0, reserved - ?) WHERE id = ?").run(rItem.kilos, rItem.stock_item_id);
                }
                await db.prepare("UPDATE requests SET status = 'RECEIVED', received_by = ?, received_at = ? WHERE id = ?").run(user.id, now(), linkedReq.id);
                await audit(user, "REQUEST_RECEIVED", "request", linkedReq.id, { reference: linkedReq.reference, deliveryReference: reference });
              }
            }
          }
        }
        for (const item of items) await replenishment.propose(db,item.stockItemId,user,audit);
        await db.exec(res.submission ? "RELEASE operation" : "COMMIT");
        return await json(res, 201, { delivery: await db.prepare("SELECT * FROM deliveries WHERE id = ?").get(delivery.lastInsertRowid), invoice, receipt });
      } catch (error) {
        await db.exec(res.submission ? "ROLLBACK TO operation; RELEASE operation" : "ROLLBACK");
        if(error.status) return await json(res,error.status,{error:error.message});
        throw error;
      }
    }
    if (req.method === "POST" && pathname === "/api/custody") {
      const user = await requireUser(req, res, ["OWNER", "MANAGER", "ACCOUNTANT", "KITCHEN", "WAITER"]);
      if (!user) return;
      const body = req.parsedBody;
      if (!body.sourceReference || !body.action) return await json(res, 400, { error: "sourceReference and action are required." });
      return await json(res, 201, { receipt: await createCustodyReceipt(user, body) });
    }
    const custodyCorrection = pathname.match(/^\/api\/custody\/(\d+)\/correct$/);
    if (req.method === "POST" && custodyCorrection) {
      const user = await requireUser(req, res, ["OWNER", "MANAGER", "ACCOUNTANT", "KITCHEN", "WAITER"]);
      if (!user) return;
      const original = await db.prepare("SELECT * FROM custody_receipts WHERE id = ?").get(Number(custodyCorrection[1]));
      if (!original) return await json(res, 404, { error: "Receipt not found." });
      const body = req.parsedBody;
      return await json(res, 201, { receipt: await createCustodyReceipt(user, {
        ...body,
        sourceType: original.source_type,
        sourceReference: original.source_reference,
        action: "CORRECTION",
        correctionOf: original.id
      }) });
    }
    if (req.method === "POST" && pathname === "/api/batches") {
      const user = await requireUser(req, res, ["KITCHEN", "MANAGER", "OWNER"]);
      if (!user) return;
      const body = req.parsedBody;
      const rawKilos = Number(body.rawKilos);
      const cookedKilos = Number(body.cookedKilos);
      const stockItemId = Number(body.stockItemId);
      const freezerKilos = Number(body.freezerKilos || 0);
      if (!stockItemId || ![rawKilos, cookedKilos, freezerKilos].every(Number.isFinite) || rawKilos <= 0 || cookedKilos < 0 || freezerKilos < 0 || freezerKilos > cookedKilos) return await json(res, 400, { error: "Valid raw, cooked and freezer kilos are required. Freezer kilos cannot exceed cooked kilos." });
      const stock = await db.prepare("SELECT * FROM stock_items WHERE id = ?").get(stockItemId);
      if (stock?.item_type === 'DISH') return await json(res, 400, { error: 'Choose a raw material for the raw cooking input.' });
      const dishId = body.dishId === undefined ? null : Number(body.dishId);
      if (dishId !== null && (!Number.isSafeInteger(dishId) || !await db.prepare("SELECT 1 FROM stock_items WHERE id = ? AND item_type = 'DISH' AND NOT EXISTS (SELECT 1 FROM inventory_preferences WHERE stock_item_id = stock_items.id AND removed = 1)").get(dishId))) return await json(res, 400, { error: 'A valid prepared dish is required.' });
      if (stock && await db.prepare("SELECT 1 FROM inventory_preferences WHERE stock_item_id = ? AND removed = 1").get(stock.id)) return await json(res, 400, { error: "A valid active stock item is required. Restore this item first." });
      if (stock && !tracksStock(stock.name)) return await json(res, 400, { error: "Ice and water are not stock tracked." });
      if (stock && !isFoodIngredient(stock.name)) return await json(res, 400, { error: "Non-food supplies cannot be used as cooking ingredients." });
      if (!stock || stock.on_hand - stock.reserved < rawKilos) return await json(res, 409, { error: "Available stock changed or is insufficient. Refresh availability and adjust raw kilos." });
      const reference = nextReference("BATCH");
      await db.exec(res.submission ? "SAVEPOINT operation" : "BEGIN");
      try {
        if(dishId !== null) {
          const dish=await db.prepare("SELECT id FROM stock_items WHERE id=? AND item_type='DISH' FOR UPDATE").get(dishId);
          if(!dish) throw Object.assign(new Error('A valid prepared dish is required.'),{status:400});
          const linked=await db.prepare('SELECT ingredient_id FROM dish_ingredient_links WHERE dish_id=?').all(dishId);
          if(linked.length && !linked.some(row=>row.ingredient_id===stockItemId)) throw Object.assign(new Error('This ingredient is not linked to the selected dish. Refresh the dish or update its ingredient in Manage inventory.'),{status:400});
          if(!linked.length) {
            await db.prepare('INSERT INTO dish_ingredient_links(dish_id,ingredient_id) VALUES (?,?)').run(dishId,stockItemId);
            await audit(user,'DISH_INGREDIENT_LINKED','stock_item',dishId,{ingredientId:stockItemId});
          }
        }
        const result = await db.prepare(`
          INSERT INTO batches (reference, stock_item_id, raw_kilos, cooked_kilos, freezer_kilos, service, created_by, created_at, dish_id)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(reference, stockItemId, rawKilos, cookedKilos, Number(body.freezerKilos || 0), body.service || "LUNCH", user.id, now(), dishId);
        await db.prepare("UPDATE stock_items SET on_hand = GREATEST(0, on_hand - ?), freezer = freezer + ? WHERE id = ?").run(rawKilos, dishId ? 0 : Number(body.freezerKilos || 0), stockItemId);
        const receipt = await createCustodyReceipt(user, {
          sourceType: "BATCH",
          deviceId: body.deviceId,
          sourceReference: reference,
          action: "RAW_RELEASED_TO_COOK",
          items: [{ stockItemId, dishId, rawKilos, cookedKilos, freezerKilos: Number(body.freezerKilos || 0) }],
          kilos: rawKilos,
          condition: "COOKING_STARTED"
        });
        await audit(user, "BATCH_CREATED", "batch", result.lastInsertRowid, { reference });
        await replenishment.propose(db,stockItemId,user,audit);
        await db.prepare("INSERT INTO reversible_entries (receipt_id, source_type, source_reference) VALUES (?, ?, ?)").run(receipt.id, receipt.source_type, receipt.source_reference);
        await db.exec(res.submission ? "RELEASE operation" : "COMMIT");
        return await json(res, 201, { batch: await db.prepare("SELECT * FROM batches WHERE id = ?").get(result.lastInsertRowid), receipt });
      } catch (error) {
        await db.exec(res.submission ? "ROLLBACK TO operation; RELEASE operation" : "ROLLBACK");
        if(error.status) return await json(res,error.status,{error:error.message});
        throw error;
      }
    }
    if (req.method === 'GET' && pathname === '/api/cooked-batches') {
      const user = await requireUser(req, res, ['KITCHEN', 'WAITER', 'MANAGER', 'OWNER']);
      if (!user) return;
      return await json(res, 200, { batches: await listCookedBatches(db) });
    }
    const batchDisplay = pathname.match(/^\/api\/batches\/(\d+)\/display$/);
    if (req.method === 'POST' && batchDisplay) {
      const user = await requireUser(req, res, ['WAITER', 'MANAGER', 'OWNER']);
      if (!user) return;
      await db.exec(res.submission ? 'SAVEPOINT operation' : 'BEGIN');
      try {
        const { batch, kilos, kind, logId } = await displayCookedBatch(db, Number(batchDisplay[1]), req.parsedBody.kilos, user.id, now());
        const receipt = await createCustodyReceipt(user, {
          sourceType: 'SERVICE_LOG', sourceReference: `SERVICE-${logId}`, action: kind, kilos,
          items: [{ stockItemId: batch.dishId || batch.stockItemId, batchId: batch.id, kilos }],
          condition: `${kind === 'REFILL' ? 'Refilled' : 'Displayed'} from ${batch.reference}; standby: ${Number((batch.standby - kilos).toFixed(6))} kg`, deviceId: req.parsedBody.deviceId
        });
        await db.prepare('INSERT INTO reversible_entries (receipt_id, source_type, source_reference) VALUES (?, ?, ?)').run(receipt.id, receipt.source_type, receipt.source_reference);
        await db.exec(res.submission ? 'RELEASE operation' : 'COMMIT');
        return await json(res, 201, { receipt });
      } catch (error) {
        await db.exec(res.submission ? 'ROLLBACK TO operation; RELEASE operation' : 'ROLLBACK');
        if (error.status) return await json(res, error.status, { error: error.message });
        throw error;
      }
    }
    if (req.method === "POST" && pathname === "/api/service-logs") {
      const user = await requireUser(req, res, ["KITCHEN", "WAITER", "MANAGER", "OWNER"]);
      if (!user) return;
      const body = req.parsedBody;
      const kilos = Number(body.kilos || 0);
      if (!Number.isFinite(kilos) || kilos <= 0 || !["DISPLAY", "REFILL", "FREEZER_OUT", "LEFTOVER"].includes(body.kind) || !await db.prepare(`SELECT 1 FROM stock_items WHERE id = ? AND ${trackedSql()} AND NOT EXISTS (SELECT 1 FROM inventory_preferences WHERE stock_item_id = stock_items.id AND removed = 1)`).get(Number(body.stockItemId)) || !["", "REUSE", "REFREEZE", "DISCARD"].includes(body.decision || "")) return await json(res, 400, { error: "A valid event, dish, decision and positive kilos are required." });
      if (body.decision && body.kind !== "LEFTOVER") return await json(res, 400, { error: "Decisions apply only to leftover counts." });
      if (body.decision === "DISCARD" && !String(body.reason || "").trim()) return await json(res, 400, { error: "A discard reason is required." });
      await db.exec(res.submission ? "SAVEPOINT operation" : "BEGIN");
      try {
        const createdAt = now();
        const kind = body.kind === 'DISPLAY' ? await require('./cooked-batches').placementKind(db, Number(body.stockItemId), body.service || null, createdAt) : body.kind;
        const result = await db.prepare(`
          INSERT INTO service_logs (kind, stock_item_id, kilos, service, decision, reason, actor_id, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `).run(kind, body.stockItemId ? Number(body.stockItemId) : null, kilos, body.service || null, body.decision || null, body.reason || null, user.id, createdAt);
        const receipt = await createCustodyReceipt(user, {
          sourceType: "SERVICE_LOG",
          deviceId: body.deviceId,
          sourceReference: `SERVICE-${result.lastInsertRowid}`,
          action: kind,
          items: body.stockItemId ? [{ stockItemId: Number(body.stockItemId), kilos }] : [],
          kilos,
          condition: body.decision || "RECORDED"
        });
        await db.prepare("INSERT INTO reversible_entries (receipt_id, source_type, source_reference) VALUES (?, ?, ?)").run(receipt.id, receipt.source_type, receipt.source_reference);
        const handoff = kind === "REFILL" ? await recordKitchenHandoff(db, user, Number(body.stockItemId), body.service || null, createdAt, receipt) : null;
        await db.exec(res.submission ? "RELEASE operation" : "COMMIT");
        return await json(res, 201, { log: { id: result.lastInsertRowid }, receipt, handoff });
      } catch (error) {
        await db.exec(res.submission ? "ROLLBACK TO operation; RELEASE operation" : "ROLLBACK");
        throw error;
      }
    }
    if (req.method === "POST" && pathname.startsWith("/api/alerts/")) {
      const match = pathname.match(/^\/api\/alerts\/(\d+)\/acknowledge$/);
      if (!match) return await json(res, 404, { error: "Alert route not found." });
      const user = await requireUser(req, res, ["OWNER", "MANAGER", "ACCOUNTANT", "KITCHEN", "WAITER"]);
      if (!user) return;
      await db.prepare("UPDATE alerts SET status = 'ACKNOWLEDGED', acknowledged_by = ?, acknowledged_at = ? WHERE id = ?").run(user.id, now(), Number(match[1]));
      await audit(user, "ALERT_ACKNOWLEDGED", "alert", match[1]);
      return await json(res, 200, { ok: true });
    }
    if (req.method === "GET" && pathname === "/api/reports/summary") {
      const user = await requireUser(req, res, ["OWNER", "MANAGER", "ACCOUNTANT"]);
      if (!user) return;
      const range = reportRange(url);
      const [current, previous] = await Promise.all([reportTotals(db, range), reportTotals(db, range.previous)]);
      return await json(res, 200, { range, current, previous });
    }
    if (req.method === "GET" && pathname === "/api/reports/waste") {
      const user = await requireUser(req, res, ["OWNER", "MANAGER", "ACCOUNTANT"]);
      if (!user) return;
      const period = url.searchParams.get("period") || "monthly";
      const dateFilter = reportDate('si.created_at', reportRange(url));
      const wasteByDish = await db.prepare(`
      SELECT s.name, si.stock_item_id, SUM(si.kilos) AS total_kilos, COUNT(*) AS occurrences,
          STRING_AGG(DISTINCT si.reason, ',') AS reasons
        FROM service_logs si
        JOIN stock_items s ON s.id = si.stock_item_id
        WHERE si.kind = 'LEFTOVER' AND si.decision = 'DISCARD' AND ${dateFilter}
          AND NOT EXISTS (SELECT 1 FROM custody_receipts c JOIN reversals r ON r.receipt_id = c.id WHERE c.source_type = 'SERVICE_LOG' AND c.source_reference = 'SERVICE-' || si.id)
        GROUP BY si.stock_item_id, s.id ORDER BY total_kilos DESC
      `).all();
      const wasteByTime = await db.prepare(`
        SELECT (si.created_at AT TIME ZONE 'Asia/Manila')::date AS date, SUM(kilos) AS total_kilos, COUNT(*) AS count
        FROM service_logs si
        WHERE kind = 'LEFTOVER' AND decision = 'DISCARD' AND ${dateFilter}
          AND NOT EXISTS (SELECT 1 FROM custody_receipts c JOIN reversals r ON r.receipt_id = c.id WHERE c.source_type = 'SERVICE_LOG' AND c.source_reference = 'SERVICE-' || si.id)
        GROUP BY date ORDER BY date DESC
      `).all();
      const totalWaste = wasteByDish.reduce((sum, row) => sum + row.total_kilos, 0);
      return await json(res, 200, { period, totalWaste, wasteByDish, wasteByTime });
    }
    if (req.method === "GET" && pathname === "/api/reports/inventory-turnover") {
      const user = await requireUser(req, res, ["OWNER", "MANAGER", "ACCOUNTANT"]);
      if (!user) return;
      const period = url.searchParams.get("period") || "monthly";
      const range = reportRange(url);
      const days = range.days;
      const turnover = await db.prepare(`
        WITH usage AS (
          SELECT s.id, s.name, s.category, s.on_hand, s.reserved, s.freezer,
            COALESCE((SELECT SUM(di.accepted_kilos) FROM delivery_items di JOIN deliveries d ON d.id = di.delivery_id
              WHERE di.stock_item_id = s.id AND ${reportDate('d.created_at', range)}
              AND NOT EXISTS (SELECT 1 FROM custody_receipts c JOIN reversals r ON r.receipt_id = c.id WHERE c.source_type = 'DELIVERY' AND c.source_reference = d.reference)), 0) AS received,
            COALESCE((SELECT SUM(b.raw_kilos) FROM batches b WHERE b.stock_item_id = s.id AND ${reportDate('b.created_at', range)}
              AND NOT EXISTS (SELECT 1 FROM custody_receipts c JOIN reversals r ON r.receipt_id = c.id WHERE c.source_type = 'BATCH' AND c.source_reference = b.reference)), 0)
              + COALESCE((SELECT SUM(t.raw_kilos) FROM takeout_movements t WHERE t.raw_stock_item_id=s.id AND t.action='PREPARE' AND ${reportDate('t.created_at', range)}), 0) AS consumed
          FROM stock_items s WHERE s.item_type = 'RAW' AND ${trackedSql("s.")} AND NOT EXISTS (SELECT 1 FROM inventory_preferences WHERE stock_item_id = s.id AND removed = 1)
        )
        SELECT *, CASE WHEN on_hand > 0 THEN ROUND((consumed / on_hand)::numeric, 2) ELSE NULL END AS turnover_ratio
        FROM usage ORDER BY turnover_ratio DESC
      `).all();
      return await json(res, 200, { period, days, turnover });
    }
    if (req.method === "GET" && pathname === "/api/reports/supplier-performance") {
      const user = await requireUser(req, res, ["OWNER", "MANAGER", "ACCOUNTANT"]);
      if (!user) return;
      const suppliers = await db.prepare(`
        SELECT d.supplier_name, COUNT(d.id) AS delivery_count,
          COALESCE(SUM((SELECT SUM(accepted_kilos) FROM delivery_items WHERE delivery_id = d.id)), 0) AS total_accepted,
          COALESCE(SUM((SELECT SUM(rejected_kilos) FROM delivery_items WHERE delivery_id = d.id)), 0) AS total_rejected,
          ROUND((AVG(CASE WHEN (SELECT SUM(rejected_kilos) FROM delivery_items WHERE delivery_id = d.id) > 0 THEN 0 ELSE 100 END))::numeric, 1) AS quality_score,
          MAX(COALESCE(d.received_at, d.created_at)) AS last_delivery
        FROM deliveries d
        WHERE d.status = 'RECEIVED' AND ${reportDate('COALESCE(d.received_at, d.created_at)', url.searchParams.has('period') ? reportRange(url) : 90)}
          AND NOT EXISTS (SELECT 1 FROM custody_receipts c JOIN reversals r ON r.receipt_id = c.id WHERE c.source_type = 'DELIVERY' AND c.source_reference = d.reference)
        GROUP BY d.supplier_name ORDER BY delivery_count DESC
      `).all();
      return await json(res, 200, { suppliers });
    }
    const itemCostRoute=pathname.match(/^\/api\/reports\/item-costs\/(\d+)$/);
    if(req.method==='GET'&&itemCostRoute) {
      if(!await requireUser(req,res,['OWNER','MANAGER','ACCOUNTANT']))return;
      try { return await json(res,200,await itemCosts.detail(db,Number(itemCostRoute[1]),url.searchParams.get('period')||'monthly')); }
      catch(error) { if(error.status)return await json(res,error.status,{error:error.message});throw error; }
    }
    if (req.method === "GET" && pathname === "/api/reports/cost-tracking") {
      const user = await requireUser(req, res, ["OWNER", "MANAGER", "ACCOUNTANT"]);
      if (!user) return;
      const period = url.searchParams.get("period") || "monthly";
      const range = reportRange(url);
      const days = range.days;
      const purchases = await db.prepare(`
     SELECT (approved_at AT TIME ZONE 'Asia/Manila')::date AS date, COUNT(*) AS count,
    SUM(total_estimate) AS estimated, 'PURCHASE' AS type
        FROM purchase_requests
        WHERE status IN ('APPROVED','PENDING_PAYMENT','PARTIAL','PAID') AND ${reportDate('approved_at', range)}
     GROUP BY date
      `).all();
      const payments = await db.prepare(`
        SELECT (p.released_at AT TIME ZONE 'Asia/Manila')::date AS date, COUNT(*) AS count,
          SUM(p.amount) AS total, p.method
        FROM payments p
        WHERE p.status = 'RELEASED' AND ${reportDate('p.released_at', range)}
        GROUP BY date, p.method
      `).all();
      const variance = await db.prepare(`
        SELECT pr.reference, pr.total_estimate,
          COALESCE((SELECT SUM(amount) FROM payments WHERE purchase_request_id = pr.id AND status = 'RELEASED'), 0) AS paid,
          ROUND((COALESCE((SELECT SUM(amount) FROM payments WHERE purchase_request_id = pr.id AND status = 'RELEASED'), 0) - pr.total_estimate)::numeric, 2) AS variance
        FROM purchase_requests pr
        WHERE pr.status IN ('APPROVED','PENDING_PAYMENT','PARTIAL','PAID') AND ${reportDate('pr.approved_at', range)}
          AND EXISTS (SELECT 1 FROM payments WHERE purchase_request_id = pr.id AND status = 'RELEASED')
        ORDER BY ABS(COALESCE((SELECT SUM(amount) FROM payments WHERE purchase_request_id = pr.id AND status = 'RELEASED'), 0) - pr.total_estimate) DESC
      `).all();
     const summary = { totalEstimated: purchases.reduce((s, r) => s + (r.estimated || 0), 0), totalPaid: payments.reduce((s, r) => s + r.total, 0) };
      return await json(res, 200, { period, days, purchases, payments, variance, summary, items: await itemCosts.summary(db,range) });
    }
    if (req.method === "GET" && pathname === "/api/reports/fulfillment-times") {
      const user = await requireUser(req, res, ["OWNER", "MANAGER", "ACCOUNTANT"]);
      if (!user) return;
      const range = reportRange(url);
      const days = range.days;
      const requests = await db.prepare(`
        SELECT r.reference, r.service, r.status,
          r.created_at, r.approved_at, r.received_at,
          COALESCE(NULLIF(p1.full_name, ''), u1.name) AS requested_by_name, COALESCE(NULLIF(p2.full_name, ''), u2.name) AS approved_by_name,
          ROUND(((EXTRACT(EPOCH FROM (r.approved_at - r.created_at)) / 60))::numeric, 1) AS approval_minutes,
          ROUND(((EXTRACT(EPOCH FROM (r.received_at - r.approved_at)) / 60))::numeric, 1) AS fulfillment_minutes,
          ROUND(((EXTRACT(EPOCH FROM (r.received_at - r.created_at)) / 60))::numeric, 1) AS total_minutes
        FROM requests r
        JOIN users u1 ON u1.id = r.requested_by
        LEFT JOIN people_accounts p1 ON p1.user_id = u1.id
        LEFT JOIN users u2 ON u2.id = r.approved_by
        LEFT JOIN people_accounts p2 ON p2.user_id = u2.id
        WHERE ${reportDate('r.created_at', range)}
        ORDER BY r.created_at DESC
      `).all();
      const avgTimes = await db.prepare(`
        SELECT AVG(EXTRACT(EPOCH FROM (approved_at - created_at)) / 60) FILTER (WHERE approved_at IS NOT NULL) AS avg_approval_minutes,
          AVG(EXTRACT(EPOCH FROM (received_at - approved_at)) / 60) FILTER (WHERE approved_at IS NOT NULL AND received_at IS NOT NULL) AS avg_fulfillment_minutes,
          AVG(EXTRACT(EPOCH FROM (received_at - created_at)) / 60) FILTER (WHERE received_at IS NOT NULL) AS avg_total_minutes
        FROM requests WHERE ${reportDate('created_at', range)}
      `).get();
      return await json(res, 200, { requests, averages: avgTimes });
    }
    if (req.method === "GET" && pathname === "/api/reports/forecast") {
      const user = await requireUser(req, res, ["OWNER", "MANAGER", "ACCOUNTANT"]);
      if (!user) return;
      const range = url.searchParams.has('period') ? reportRange(url) : null;
      const days = range ? range.days : Math.min(90, Math.max(7, Number(url.searchParams.get("days")) || 30));
      if (!Number.isInteger(days)) throw new Error('A valid whole number of forecast days is required.');
      const forecast = await replenishment.forecast(db,days,range);
      return await json(res, 200, { periodDays: days, forecast });
    }
    if (req.method === "GET" && pathname === "/api/reports/service-cost") {
      const user = await requireUser(req, res, ["OWNER", "MANAGER", "ACCOUNTANT"]);
      if (!user) return;
      const range = reportRange(url);
      const days = range.days;
      const services = await db.prepare(`
        SELECT b.service, COUNT(*) AS batches,
          ROUND((SUM(b.raw_kilos * s.usual_price))::numeric, 2) AS estimated_food_cost,
          ROUND((SUM(b.raw_kilos))::numeric, 1) AS raw_kilos,
          ROUND((SUM(b.cooked_kilos))::numeric, 1) AS cooked_kilos,
          ROUND((SUM(b.cooked_kilos) / SUM(b.raw_kilos))::numeric, 3) AS average_yield
        FROM batches b JOIN stock_items s ON s.id = b.stock_item_id
        WHERE ${reportDate('b.created_at', range)}
          AND NOT EXISTS (SELECT 1 FROM custody_receipts c JOIN reversals r ON r.receipt_id = c.id WHERE c.source_type = 'BATCH' AND c.source_reference = b.reference)
        GROUP BY b.service ORDER BY estimated_food_cost DESC
      `).all();
      return await json(res, 200, { periodDays: days, services });
    }
    if (req.method === "GET" && pathname === "/api/backups") {
      const user = await requireUser(req, res, ["OWNER", "MANAGER"]);
      if (!user) return;
      const backups = listBackups().map((b) => ({ name: b.name, size: b.size, created: b.created }));
      return await json(res, 200, { backups });
    }
    if (req.method === "GET" && pathname === "/api/backups/download") {
      const user = await requireUser(req, res, ["OWNER", "MANAGER"]);
      if (!user) return;
      const name = url.searchParams.get("name") || "";
      const backup = listBackups().find((entry) => entry.name === name);
      if (!backup) return await json(res, 404, { error: "Backup not found." });
      res.writeHead(200, { "content-type": "application/octet-stream", "content-disposition": `attachment; filename=\"${backup.name}\"`, "content-length": backup.size });
      return fs.createReadStream(backup.path).pipe(res);
    }
    if (req.method === "POST" && pathname === "/api/backups") {
      const user = await requireUser(req, res, ["OWNER", "MANAGER"]);
      if (!user) return;
      const body = await parseJson(req);
      const label = String(body.label || "manual").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 32) || "manual";
      const backup = createBackup(label);
      await audit(user, "BACKUP_CREATED", "backup", backup.name);
      return await json(res, 201, { ok: true, backup: { name: backup.name, size: backup.size, created: backup.created } });
    }
    if (req.method === "POST" && pathname === "/api/backups/restore") {
      const user = await requireUser(req, res, ["OWNER"]);
      if (!user) return;
      const body = await parseJson(req);
      const name = String(body.name || "");
      if (!name || name.includes("/") || name.includes("\\") || !name.endsWith(".dump")) {
        return await json(res, 400, { error: "A valid backup filename is required." });
      }
      const available = listBackups().some((b) => b.name === name);
      if (!available) return await json(res, 404, { error: "Backup not found." });
      stageRestoreBackup(name);
      await audit(user, "BACKUP_RESTORE_SCHEDULED", "backup", name);
      return await json(res, 200, { ok: true, restored: name, note: "Restore is staged safely. Restart the server to apply it; a safety backup will be created first." });
    }
    if (req.method === "GET" && pathname === "/api/reports/export") {
      const user = await requireUser(req, res, ["OWNER", "MANAGER", "ACCOUNTANT"]);
      if (!user) return;
      const type = url.searchParams.get("type");
      const range = reportRange(url);
      const days = range.days;
      let data, filename;
      if (type === "waste") {
        data = await db.prepare(`
          SELECT s.name AS dish, si.kilos, si.service, si.reason, si.created_at, u.name AS recorded_by
          FROM service_logs si
          JOIN stock_items s ON s.id = si.stock_item_id
          JOIN users u ON u.id = si.actor_id
          WHERE si.kind = 'LEFTOVER' AND si.decision = 'DISCARD'
            AND ${reportDate('si.created_at', range)}
            AND NOT EXISTS (SELECT 1 FROM custody_receipts c JOIN reversals r ON r.receipt_id = c.id WHERE c.source_type = 'SERVICE_LOG' AND c.source_reference = 'SERVICE-' || si.id)
          ORDER BY si.created_at DESC
        `).all();
        filename = `waste-report-${new Date().toISOString().slice(0, 10)}.csv`;
      } else if (type === "inventory") {
        data = await listInventory(db);
        filename = `inventory-${new Date().toISOString().slice(0, 10)}.csv`;
      } else if (type === "purchases") {
        data = await db.prepare(`
          SELECT pr.reference, pr.status, pr.total_estimate, pr.created_at, pr.approved_at,
            s.name AS supplier, u1.name AS prepared_by, u2.name AS approved_by
          FROM purchase_requests pr
          LEFT JOIN suppliers s ON s.id = pr.supplier_id
          JOIN users u1 ON u1.id = pr.prepared_by
          LEFT JOIN users u2 ON u2.id = pr.approved_by
          WHERE ${reportDate('pr.created_at', range)}
          ORDER BY pr.created_at DESC
        `).all();
        filename = `purchases-${new Date().toISOString().slice(0, 10)}.csv`;
      } else if (type === "payments") {
        data = await db.prepare(`
          SELECT p.reference, p.amount, p.method, p.status, p.created_at, p.approved_at, p.released_at,
            pr.reference AS purchase_reference, u1.name AS prepared_by, u2.name AS approved_by, u3.name AS released_by
          FROM payments p
          JOIN purchase_requests pr ON pr.id = p.purchase_request_id
          JOIN users u1 ON u1.id = p.prepared_by
          LEFT JOIN users u2 ON u2.id = p.approved_by
          LEFT JOIN users u3 ON u3.id = p.released_by
          WHERE ${reportDate('p.created_at', range)}
          ORDER BY p.created_at DESC
        `).all();
        filename = `payments-${new Date().toISOString().slice(0, 10)}.csv`;
      } else {
        return await json(res, 400, { error: "Invalid export type. Use: waste, inventory, purchases, or payments." });
      }
      const columns = {
        waste: ['dish', 'kilos', 'service', 'reason', 'created_at', 'recorded_by'],
        inventory: ['name', 'category', 'onHand', 'reserved', 'freezer', 'reorderPoint', 'usualPrice'],
        purchases: ['reference', 'status', 'total_estimate', 'created_at', 'approved_at', 'supplier', 'prepared_by', 'approved_by'],
        payments: ['reference', 'amount', 'method', 'status', 'created_at', 'approved_at', 'released_at', 'purchase_reference', 'prepared_by', 'approved_by', 'released_by']
      };
      const headers = columns[type];
      if (url.searchParams.get('format') === 'json') return await json(res, 200, { columns: headers, rows: data });
      const csv = [headers.join(","), ...data.map((row) => headers.map((h) => {
        let val = String(row[h] ?? '');
        if (typeof row[h] === 'string' && /^[\s]*[=+@-]/.test(val)) val = "'" + val;
        return /[,"\r\n]/.test(val) ? `"${val.replaceAll('"', '""')}"` : val;
      }).join(","))].join("\r\n");
      res.writeHead(200, { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${filename}"` });
      return res.end(csv);
    }
    return await json(res, 404, { error: "API route not found." });
  } catch (error) {
    console.error(error);
    return await json(res, error.message.includes("required") || error.message.includes("valid") ? 400 : 500, { error: error.message });
  }
}

function serveStatic(req, res, pathname) {
  const requested = pathname === "/" ? "/index.html" : pathname;
  const filePath = path.normalize(path.join(staticRoot, requested));
  if (!filePath.startsWith(staticRoot)) return text(res, 403, "Forbidden");
  fs.stat(filePath, (error, stats) => {
    if (error || !stats.isFile()) return text(res, 404, "Not found");
    const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".svg": "image/svg+xml" };
    const stream = fs.createReadStream(filePath);
    stream.on('error', () => {
      if (!res.headersSent) return text(res, 404, 'Not found');
      res.destroy();
    });
    stream.once('open', () => {
      res.writeHead(200, { "content-type": types[path.extname(filePath)] || "application/octet-stream", "cache-control": "no-cache" });
      stream.pipe(res);
    });
  });
}

const server = http.createServer(async (req, res) => {
  if (['POST', 'PUT', 'PATCH'].includes(req.method)) res.once('finish', () => {
    if (res.statusCode >= 200 && res.statusCode < 300 && !req.url.startsWith('/api/public/booking-payment/status')) require('../scripts/snapshot').recordChange();
  });
  await ready.catch(() => {});
  db.withSession(["POST", "PUT", "PATCH"].includes(req.method), () => route(req, res)).catch(async (error) => {
    console.error(error);
    await json(res, 500, { error: "Unexpected server error." });
  });
});

let bookingExpiryTimer,bookingExpiryRunning=false;
server.on('listening',()=>{
  bookingExpiryTimer=setInterval(async()=>{
    if(bookingExpiryRunning)return;bookingExpiryRunning=true;
    try {await db.withSession(true,()=>require('./booking-payment').expire(db));}
    catch(error){console.error('Booking hold cleanup failed:',error.message);}
    finally{bookingExpiryRunning=false;}
  },15000);bookingExpiryTimer.unref();
});
server.on('close',()=>clearInterval(bookingExpiryTimer));

if (require.main === module) {
  if (process.env.TONG_SNAPSHOT_ACTIVE === '1') {
    let stopping = false;
    for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, async () => {
      if (stopping) return;
      stopping = true;
      server.close(async () => {
        await require('../scripts/snapshot').flushPending();
        await db.close();
        process.exit(0);
      });
    });
  }
  ready.then(() => new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(PORT, () => {
      server.removeListener('error', reject);
      console.log(`Tong Seafood Buffet running at http://localhost:${PORT}`);
      resolve();
    });
  })).catch(async (error) => {
    console.error(error.code === 'EADDRINUSE'
      ? `Port ${PORT} is already in use. Stop the existing Tong server with Ctrl+C in its PowerShell window, then run npm start again.`
      : error.message);
    await db.close();
    process.exitCode = 1;
  });
}

module.exports = { server, dashboard, createCustodyReceipt };
