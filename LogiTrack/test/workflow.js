import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {deflateSync} from 'node:zlib';
import {action,state,migrate,track,proof,districts} from '../dist/domain.js';
import {routeTo} from '../dist/route.js';

const form = {
  recipient:'Demo',contact:'Test contact',address:'Example building',unit:'12/F',
  quantity:5,payment:'authorized',district:'Kwun Tong',locality:'Yau Tong',
};
function setup() {
  const db = new DatabaseSync(':memory:');
  migrate(db);
  return {db,doit:(role,cmd,p,t,id = role) => action(db,{role,id},cmd,p,t)};
}
const stock = db => state(db,{role:'admin'}).stock;
function png() {
  const chunk = (label,data) => {
    const body = Buffer.concat([Buffer.from(label),data]);
    let crc = -1;
    for (const byte of body) {
      crc ^= byte;
      for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
    const head = Buffer.alloc(4), tail = Buffer.alloc(4);
    head.writeUInt32BE(data.length);
    tail.writeUInt32BE((crc ^ -1) >>> 0);
    return Buffer.concat([head,body,tail]);
  };
  const header = Buffer.from([0,0,0,1,0,0,0,1,8,6,0,0,0]);
  return 'data:image/png;base64,' + Buffer.concat([
    Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),
    chunk('IDAT',deflateSync(Buffer.from([0,64,50,42,255]))),chunk('IEND',Buffer.alloc(0)),
  ]).toString('base64');
}

test('Timed delivery with valid proof, delay and public timeline', () => {
  const {db,doit} = setup();
  const {code} = doit('customer','create',form,1000);
  assert.equal(stock(db),15);
  doit('operations','approve',{code},2000);
  doit('operations','assign',{code},3000);
  assert.deepEqual(track(db,code).events[0],{status:'Approved',at:3000,type:'assigned',description:'Vehicle assigned'});
  doit('warehouse','pack',{code,zone:'Private zone',seconds:30},4000);
  assert.throws(() => doit('warehouse','dispatch',{code},33999),/underway/);
  const {eta} = doit('warehouse','dispatch',{code},34000);
  assert.equal(eta,34000 + routeTo('Yau Tong').minutes*60000);
  assert.equal(doit('driver','delay',{code},35000).eta,eta + 600000);
  assert.throws(() => doit('driver','deliver',{code}),/valid PNG/);
  assert.throws(() => doit('driver','deliver',{code,signature:png().slice(0,-8)}),/valid PNG/);
  const signature = png();
  doit('driver','deliver',{code,signature},36000);
  const publicOrder = track(db,code);
  assert.equal(publicOrder.status,'Delivered');
  assert.deepEqual(publicOrder.events.map(event => event.type),['delivered','delayed','dispatched','packed','assigned','approved','received']);
  for (const value of [form.contact,form.address,'Private zone',signature]) assert.ok(!JSON.stringify(publicOrder).includes(value));
  assert.deepEqual(Object.keys(publicOrder).sort(),['code','eta','events','status']);
  assert.equal(state(db,{role:'customer',id:'customer'}).orders[0].signature,undefined);
  assert.equal(proof(db,{role:'customer',id:'customer'},code).signature,signature);
  assert.throws(() => proof(db,{role:'customer',id:'customer-b'},code));
});

test('Shortage, declined payment, cancellation and role restrictions', () => {
  const {db,doit} = setup();
  assert.throws(() => doit('customer','create',{...form,payment:'declined'}),/No order was created/);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM orders').get().n,0);
  const shortage = doit('customer','create',{...form,quantity:21});
  assert.deepEqual([shortage.status,shortage.reason,shortage.quantity,shortage.available],['Cancelled','shortage',21,20]);
  assert.equal(track(db,shortage.code).events[0].type,'shortage');
  assert.equal(stock(db),20);
  const order = doit('customer','create',form);
  assert.throws(() => doit('driver','approve',order));
  assert.throws(() => doit('customer','cancel',order,undefined,'customer-b'));
  assert.equal(doit('customer','cancel',order).released,5);
  assert.throws(() => doit('customer','cancel',order));
  assert.equal(stock(db),20);
  assert.deepEqual(track(db,order.code).events.map(event=>event.status),['Cancelled','Pending']);
});

test('Busy vehicle, no duplicate wait event and retry after release', () => {
  const {db,doit} = setup();
  const a = doit('customer','create',form), b = doit('customer','create',form);
  for (const order of [a,b]) doit('operations','approve',order);
  assert.equal(doit('operations','assign',a).outcome,'assigned');
  for (let i = 0; i < 2; i++) assert.equal(doit('operations','assign',b).outcome,'waiting');
  assert.equal(track(db,b.code).events.filter(event => event.type === 'waiting').length,1);
  doit('operations','cancel',a);
  assert.equal(doit('operations','assign',b).vehicle,'VAN-01');
  assert.deepEqual(state(db,{role:'driver',id:'driver'}).orders.map(order=>order.code),[b.code]);
});

test('All 18 districts accept shipments and a custom locality falls back to district routing', () => {
  const {db,doit} = setup();
  const all = Object.values(districts).flat();
  assert.equal(new Set(all).size,18);
  for (const district of all) {
    assert.ok(routeTo(district).minutes > 0);
    assert.equal(doit('customer','create',{...form,district,quantity:1,locality:'Custom village'}).status,'Pending');
  }
  const {code} = doit('customer','create',{...form,quantity:1,locality:'Custom estate'});
  doit('operations','approve',{code});
  doit('operations','assign',{code});
  doit('warehouse','pack',{code,zone:'A1',seconds:30},1000);
  doit('warehouse','dispatch',{code},31000);
  const order = state(db,{role:'customer',id:'customer'}).orders.find(item => item.code === code);
  assert.equal(order.route_level,'district');
  assert.match(order.route,/Kwun Tong ·/);
});

test('Idempotent create and restock reuse results without duplicate writes', () => {
  const {db,doit} = setup();
  const data = {...form,requestId:'create-1'};
  assert.deepEqual(doit('customer','create',data),doit('customer','create',data));
  assert.equal(stock(db),15);
  assert.throws(()=>doit('customer','create',{...data,quantity:2}),/different details/);
  const restock = {requestId:'restock-1',quantity:5};
  assert.deepEqual(doit('admin','restock',restock),{before:15,after:20,quantity:5});
  doit('admin','restock',restock);
  assert.equal(stock(db),20);
  assert.equal(state(db,{role:'admin'}).adjustments.length,1);
});

test('Customer accounts are isolated and Operations can create for either customer', () => {
  const {db,doit} = setup();
  const a = doit('customer','create',form), b = doit('customer','create',form,undefined,'customer-b');
  assert.throws(() => doit('operations','create',form),/Choose a customer/);
  const onBehalf = doit('operations','create',{...form,customer:'customer'});
  const codes = id => state(db,{role:'customer',id}).orders.map(order => order.code).sort();
  assert.deepEqual(codes('customer'),[a.code,onBehalf.code].sort());
  assert.deepEqual(codes('customer-b'),[b.code]);
  assert.equal(state(db,{role:'customer',id:'customer'}).stock,undefined);
});

test('Re-running migration preserves a legacy order, stock, event, and proof', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE inventory(id INTEGER PRIMARY KEY,available INTEGER NOT NULL CHECK(available>=0));
    INSERT INTO inventory VALUES(1,13);
    CREATE TABLE orders(code TEXT PRIMARY KEY,owner TEXT,recipient TEXT,address TEXT,contact TEXT,district TEXT,quantity INTEGER,status TEXT,created INTEGER,driver TEXT,zone TEXT,ready INTEGER,eta INTEGER,route TEXT,signature TEXT);
    CREATE TABLE events(id INTEGER PRIMARY KEY,code TEXT,status TEXT,note TEXT,at INTEGER);
  `);
  db.prepare('INSERT INTO orders VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(
    'LT-LEGACY','operations','Private','Legacy address','Private contact','Islands',7,'Delivered',1,
    'driver','A1',null,42,'Legacy route',png());
  db.exec("INSERT INTO events VALUES(1,'LT-LEGACY','Delivered','Recipient signed. Delivery confirmed.',42)");
  migrate(db);
  migrate(db);
  assert.equal(stock(db),13);
  assert.equal(track(db,'LT-LEGACY').events[0].type,'delivered');
  assert.equal(state(db,{role:'customer',id:'customer'}).orders.length,0);
  action(db,{role:'operations',id:'operations'},'linkCustomer',{code:'LT-LEGACY',customer:'customer-b'},50);
  assert.equal(state(db,{role:'customer',id:'customer-b'}).orders[0].code,'LT-LEGACY');
  assert.equal(state(db,{role:'driver',id:'driver'}).orders[0].address,'Legacy address');
  assert.equal(proof(db,{role:'customer',id:'customer-b'},'LT-LEGACY').signature,png());
});
