import {deliveryRoute} from './route.js';
import {validSignature} from './signature.js';

export const stages = ['Pending', 'Approved', 'Processing', 'Dispatched', 'Delivered'];
export const roles = ['customer', 'operations', 'warehouse', 'driver', 'admin'];
export const customers = [
  {id: 'customer', label: 'Customer A'},
  {id: 'customer-b', label: 'Customer B'},
];
export const districts = {
  'Hong Kong Island': ['Central and Western', 'Eastern', 'Southern', 'Wan Chai'],
  Kowloon: ['Kowloon City', 'Yau Tsim Mong', 'Sham Shui Po', 'Wong Tai Sin', 'Kwun Tong'],
  'New Territories': ['Tai Po', 'Yuen Long', 'Tuen Mun', 'North', 'Sai Kung', 'Sha Tin', 'Tsuen Wan', 'Kwai Tsing', 'Islands'],
};

export const schema = `
CREATE TABLE IF NOT EXISTS inventory(id INTEGER PRIMARY KEY,available INTEGER NOT NULL CHECK(available>=0));
INSERT OR IGNORE INTO inventory VALUES(1,20);
CREATE TABLE IF NOT EXISTS orders(code TEXT PRIMARY KEY,owner TEXT,recipient TEXT,address TEXT,contact TEXT,district TEXT,quantity INTEGER,status TEXT,created INTEGER,driver TEXT,zone TEXT,ready INTEGER,eta INTEGER,route TEXT,signature TEXT);
CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY,code TEXT,status TEXT,note TEXT,at INTEGER);
CREATE INDEX IF NOT EXISTS order_events ON events(code,id);
CREATE TABLE IF NOT EXISTS operations_log(actor TEXT,command TEXT,request_id TEXT,payload TEXT,result TEXT,PRIMARY KEY(actor,command,request_id));
CREATE TABLE IF NOT EXISTS stock_log(id INTEGER PRIMARY KEY,actor TEXT,at INTEGER,quantity INTEGER,before INTEGER,after INTEGER);
`;

export function migrate(db) {
  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec(schema);
    for (const [table, fields] of [
      ['orders', ['locality', 'unit', 'route_level', 'cancel_reason']],
      ['events', ['kind']],
    ]) {
      const existing = db.prepare('PRAGMA table_info(' + table + ')').all().map(column => column.name);
      for (const field of fields) {
        if (!existing.includes(field)) db.exec('ALTER TABLE ' + table + ' ADD COLUMN ' + field + ' TEXT');
      }
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

const messages = {
  received: 'Order received',
  shortage: 'Order cancelled — insufficient stock',
  approved: 'Order approved',
  assigned: 'Vehicle assigned',
  waiting: 'Waiting for vehicle',
  packed: 'Packing started',
  dispatched: 'Handed to driver',
  delayed: 'Delivery delayed',
  delivered: 'Delivered',
  cancelled: 'Order cancelled',
  owner_assigned: 'Customer account linked',
};
const legacyKind = [
  [/Insufficient stock/i, 'shortage'], [/stock released/i, 'cancelled'],
  [/Vehicle busy/i, 'waiting'], [/driver reserved/i, 'assigned'],
  [/Packing started/i, 'packed'], [/handed the parcel/i, 'dispatched'],
  [/reported.*delay/i, 'delayed'], [/Delivery confirmed/i, 'delivered'],
  [/Operations approved/i, 'approved'], [/Order received/i, 'received'],
];
function history(db, code) {
  return db.prepare('SELECT status,note,at,kind FROM events WHERE code=? ORDER BY at DESC,id DESC').all(code)
    .map(event => {
      const type = event.kind || legacyKind.find(([pattern]) => pattern.test(event.note || ''))?.[1] || 'status';
      return {status: event.status, at: event.at, type, description: messages[type] || 'Shipment status updated'};
    });
}
function requireValue(ok, message) {
  if (!ok) throw Error(message);
}
const clean = value => String(value ?? '').trim().slice(0, 240);
const validDistricts = Object.values(districts).flat();
const stockOf = db => db.prepare('SELECT available FROM inventory WHERE id=1').get().available;
const active = stages.slice(0, 3);
const transitions = {
  approve: ['operations', 'Pending'],
  assign: ['operations', 'Approved'],
  pack: ['warehouse', 'Approved'],
  dispatch: ['warehouse', 'Processing'],
  delay: ['driver', 'Dispatched'],
  deliver: ['driver', 'Dispatched'],
};

export function action(db, user, cmd, p = {}, now = Date.now()) {
  const {role, id} = user;
  const one = (sql, ...args) => db.prepare(sql).get(...args);
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  const log = (code, status, kind) => run(
    'INSERT INTO events(code,status,note,at,kind) VALUES(?,?,?,?,?)', code, status, messages[kind], now, kind);
  const repeatable = ['create', 'restock'].includes(cmd) && p.requestId != null;
  const payload = repeatable ? JSON.stringify(Object.entries(p).sort(([a], [b]) => a.localeCompare(b))) : null;
  db.exec('BEGIN IMMEDIATE');
  try {
    let result;
    if (repeatable) {
      requireValue(typeof p.requestId === 'string' && /^[\w-]{1,80}$/.test(p.requestId), 'Invalid request ID.');
      const prior = one('SELECT payload,result FROM operations_log WHERE actor=? AND command=? AND request_id=?', id, cmd, p.requestId);
      if (prior) {
        requireValue(prior.payload === payload, 'This request ID was used with different details.');
        result = JSON.parse(prior.result);
      }
    }
    if (!result) {
      result = change();
      if (repeatable) run('INSERT INTO operations_log VALUES(?,?,?,?,?)', id, cmd, p.requestId, payload, JSON.stringify(result));
    }
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }

  function change() {
    if (cmd === 'create') {
      requireValue(['customer', 'operations'].includes(role), 'Sign in as Customer or Operations.');
      const owner = role === 'customer' ? id : p.customer;
      requireValue(customers.some(customer => customer.id === owner), 'Choose a customer account.');
      const quantity = Number(p.quantity);
      requireValue(Number.isInteger(quantity) && quantity >= 1 && quantity <= 10000, 'Enter a quantity from 1 to 10,000.');
      requireValue(validDistricts.includes(p.district) && [p.recipient, p.address, p.contact].every(value => clean(value)),
        'Enter a delivery district, street address and recipient details.');
      requireValue(p.payment === 'authorized', 'Demo payment declined. No order was created.');
      const code = 'LT-' + crypto.randomUUID().replaceAll('-', '').slice(0, 20).toUpperCase();
      const available = stockOf(db);
      const status = quantity <= available ? 'Pending' : 'Cancelled';
      const reason = status === 'Cancelled' ? 'shortage' : null;
      run(`INSERT INTO orders(code,owner,recipient,address,contact,district,quantity,status,created,locality,unit,cancel_reason)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`, code, owner, clean(p.recipient), clean(p.address), clean(p.contact),
        p.district, quantity, status, now, clean(p.locality), clean(p.unit), reason);
      if (!reason) run('UPDATE inventory SET available=available-? WHERE id=1', quantity);
      log(code, status, reason || 'received');
      return {code, status, reason, quantity, available};
    }
    if (cmd === 'restock') {
      const quantity = Number(p.quantity);
      requireValue(role === 'admin' && Number.isInteger(quantity) && quantity > 0 && quantity <= 10000,
        'Enter a valid administrator stock adjustment.');
      const before = stockOf(db), after = before + quantity;
      run('UPDATE inventory SET available=? WHERE id=1', after);
      run('INSERT INTO stock_log(actor,at,quantity,before,after) VALUES(?,?,?,?,?)', id, now, quantity, before, after);
      return {before, after, quantity};
    }
    const code = p.code;
    requireValue(typeof code === 'string' && code.length <= 80, 'Shipment not found.');
    const order = one('SELECT owner,quantity,status,driver,district,locality,ready,eta FROM orders WHERE code=?', code);
    requireValue(order, 'Shipment not found.');
    if (cmd === 'linkCustomer') {
      requireValue(role === 'operations' && !customers.some(customer => customer.id === order.owner) &&
        customers.some(customer => customer.id === p.customer), 'Customer assignment unavailable.');
      run('UPDATE orders SET owner=? WHERE code=?', p.customer, code);
      log(code, order.status, 'owner_assigned');
      return {code};
    }
    if (cmd === 'cancel') {
      requireValue((role === 'operations' || (role === 'customer' && order.owner === id)) && active.includes(order.status),
        'Cancellation unavailable.');
      if (p.expectedStatus) requireValue(p.expectedStatus === order.status, 'Shipment status changed. Refresh and try again.');
      run("UPDATE orders SET status='Cancelled',driver=NULL,eta=NULL,cancel_reason='cancelled' WHERE code=?", code);
      run('UPDATE inventory SET available=available+? WHERE id=1', order.quantity);
      log(code, 'Cancelled', 'cancelled');
      return {code, status: 'Cancelled', released: order.quantity};
    }
    const transition = transitions[cmd];
    requireValue(transition?.[0] === role && transition[1] === order.status, 'Action unavailable for this role or stage.');
    if (role === 'driver') requireValue(order.driver === id, 'This task belongs to another driver.');
    switch (cmd) {
      case 'approve':
        run("UPDATE orders SET status='Approved' WHERE code=?", code);
        log(code, 'Approved', 'approved');
        break;
      case 'assign':
        requireValue(!order.driver, 'Driver already assigned.');
        if (one("SELECT code FROM orders WHERE driver='driver' AND status NOT IN ('Delivered','Cancelled')")) {
          if (!history(db, code).some(event => event.type === 'waiting')) log(code, 'Approved', 'waiting');
          return {code, outcome: 'waiting'};
        }
        run("UPDATE orders SET driver='driver' WHERE code=?", code);
        log(code, 'Approved', 'assigned');
        return {code, outcome: 'assigned', driver: 'Driver', vehicle: 'VAN-01'};
      case 'pack':
        requireValue(order.driver && [30, 60, 300].includes(+p.seconds) && clean(p.zone),
          'Assign a driver, choose a packing time and enter a zone.');
        run("UPDATE orders SET status='Processing',ready=?,zone=? WHERE code=?", now + 1000 * p.seconds, clean(p.zone), code);
        log(code, 'Processing', 'packed');
        break;
      case 'dispatch': {
        requireValue(order.ready && now >= order.ready, 'Packing is still underway.');
        const route = deliveryRoute(order.district, order.locality);
        const eta = now + route.minutes * 60000;
        run("UPDATE orders SET status='Dispatched',eta=?,route=?,route_level=? WHERE code=?",
          eta, route.path.join(' → ') + ' · ' + route.km + ' km', route.level, code);
        log(code, 'Dispatched', 'dispatched');
        return {code, eta};
      }
      case 'delay': {
        const eta = Math.max(now, order.eta) + 600000;
        run('UPDATE orders SET eta=? WHERE code=?', eta, code);
        log(code, 'Dispatched', 'delayed');
        return {code, eta};
      }
      case 'deliver':
        requireValue(validSignature(p.signature), 'Capture a valid PNG signature and try again.');
        run("UPDATE orders SET status='Delivered',signature=? WHERE code=?", p.signature, code);
        log(code, 'Delivered', 'delivered');
        break;
    }
    return {code};
  }
}

export function state(db, {id, role}) {
  const result = {role, updated: Date.now(), orders: []};
  if (role !== 'customer') result.stock = stockOf(db);
  if (role === 'admin') {
    result.adjustments = db.prepare('SELECT actor,at,quantity,before,after FROM stock_log ORDER BY id DESC LIMIT 25').all();
    return result;
  }
  if (role === 'operations') result.customers = customers;
  const scopes = {customer: ['WHERE owner=?', id], driver: ['WHERE driver=?', id],
    warehouse: ["WHERE status IN ('Approved','Processing') AND driver IS NOT NULL"], operations: ['']};
  const [filter, ...params] = scopes[role];
  const fields = {
    customer: 'quantity,route,route_level',
    operations: 'quantity,driver,owner',
    warehouse: 'quantity,driver,zone,ready',
    driver: 'driver,recipient,address,contact,unit,route,route_level',
  };
  result.orders = db.prepare(`SELECT code,status,district,locality,eta,created,cancel_reason,${fields[role]}
    FROM orders ${filter} ORDER BY created DESC,rowid DESC`).all(...params);
  for (const order of result.orders) order.events = history(db, order.code);
  return result;
}

export function track(db, code) {
  const order = db.prepare('SELECT code,status,eta FROM orders WHERE code=?').get(code);
  requireValue(order, 'Shipment not found.');
  order.events = history(db, code).filter(event => event.type !== 'owner_assigned');
  return order;
}

export function proof(db, {id, role}, code) {
  const order = db.prepare('SELECT owner,driver,signature FROM orders WHERE code=?').get(code);
  requireValue(order && (role === 'operations' || (role === 'customer' && order.owner === id) ||
    (role === 'driver' && order.driver === id)), 'Signature unavailable.');
  return {signature: order.signature};
}
