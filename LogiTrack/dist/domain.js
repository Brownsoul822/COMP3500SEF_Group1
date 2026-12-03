import {routeTo} from './route.js';
export const stages=['Pending','Approved','Processing','Dispatched','Delivered'];
export const roles=['customer','operations','warehouse','driver','admin'];
export const districts={'Hong Kong Island':['Central and Western','Eastern','Southern','Wan Chai'],'Kowloon':['Kowloon City','Yau Tsim Mong','Sham Shui Po','Wong Tai Sin','Kwun Tong'],'New Territories':['Tai Po','Yuen Long','Tuen Mun','North','Sai Kung','Sha Tin','Tsuen Wan','Kwai Tsing','Islands']};
export const schema=`
CREATE TABLE IF NOT EXISTS inventory(id INTEGER PRIMARY KEY,available INTEGER NOT NULL CHECK(available>=0));
INSERT OR IGNORE INTO inventory VALUES(1,20);
CREATE TABLE IF NOT EXISTS orders(code TEXT PRIMARY KEY,owner TEXT,recipient TEXT,address TEXT,contact TEXT,district TEXT,quantity INTEGER,status TEXT,created INTEGER,driver TEXT,zone TEXT,ready INTEGER,eta INTEGER,route TEXT,signature TEXT);
CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY,code TEXT,status TEXT,note TEXT,at INTEGER);
CREATE INDEX IF NOT EXISTS order_events ON events(code,id);`;
export function requireValue(ok,message){if(!ok)throw Error(message)}
const clean=v=>String(v??'').trim().slice(0,240);
export function action(db,user,cmd,p={},now=Date.now()){
 const {role,id}=user;
 const one=(sql,...args)=>db.prepare(sql).get(...args);
 const run=(sql,...args)=>db.prepare(sql).run(...args);
 const log=(code,status,note)=>run('INSERT INTO events(code,status,note,at) VALUES(?,?,?,?)',code,status,note,now);
 db.exec('BEGIN IMMEDIATE');
 try{
 let code=p.code;
 if(cmd==='create'){
 requireValue(['customer','operations'].includes(role),'Sign in as Customer or Operations.');
 const q=Number(p.quantity);
 requireValue(Number.isInteger(q)&&q>=1&&q<=10000&&Object.values(districts).flat().includes(p.district)&&[p.recipient,p.address,p.contact].every(v=>clean(v)),'Enter a valid quantity, district and recipient details.');
 requireValue(p.payment==='authorized','Demo payment was declined.');
 code='LT-'+crypto.randomUUID().replaceAll('-','').slice(0,20).toUpperCase();
 const stock=one('SELECT available FROM inventory WHERE id=1').available;
 const status=q<=stock?'Pending':'Cancelled';
 run('INSERT INTO orders(code,owner,recipient,address,contact,district,quantity,status,created) VALUES(?,?,?,?,?,?,?,?,?)',code,id,clean(p.recipient),clean(p.address),clean(p.contact),p.district,q,status,now);
 if(q<=stock)run('UPDATE inventory SET available=available-? WHERE id=1',q);
 log(code,status,q<=stock?'Order received. Stock reserved.':'Order declined. Insufficient stock.');
 }else if(cmd==='restock'){
 requireValue(role==='admin'&&Number.isInteger(+p.quantity)&&+p.quantity>0&&+p.quantity<=10000,'Enter a valid administrator stock adjustment.');
 run('UPDATE inventory SET available=available+? WHERE id=1',+p.quantity);
 }else{
 const o=one('SELECT * FROM orders WHERE code=?',code);
 requireValue(o,'Shipment not found.');
 const allowed={approve:['operations','Pending'],assign:['operations','Approved'],pack:['warehouse','Approved'],dispatch:['warehouse','Processing'],delay:['driver','Dispatched'],deliver:['driver','Dispatched']};
 if(cmd==='cancel'){
 requireValue((role==='operations'||(role==='customer'&&o.owner===id))&&stages.slice(0,3).includes(o.status),'Cancellation unavailable.');
 run("UPDATE orders SET status='Cancelled',driver=NULL,eta=NULL WHERE code=?",code);
 run('UPDATE inventory SET available=available+? WHERE id=1',o.quantity);log(code,'Cancelled','Order cancelled. Reserved stock released.');
 }else{
 requireValue(allowed[cmd]&&allowed[cmd][0]===role&&allowed[cmd][1]===o.status,'Action unavailable for this role or stage.');
 if(role==='driver')requireValue(o.driver===id,'This task belongs to another driver.');
 if(cmd==='approve'){run("UPDATE orders SET status='Approved' WHERE code=?",code);log(code,'Approved','Operations approved the shipment.');}
 if(cmd==='assign'){
 requireValue(!o.driver,'Driver already assigned.');
 if(one("SELECT code FROM orders WHERE driver='driver' AND status NOT IN ('Delivered','Cancelled')")){
 log(code,'Approved','Vehicle busy. Awaiting assignment.');
 }else{run("UPDATE orders SET driver='driver' WHERE code=?",code);log(code,'Approved','VAN-01 and its driver reserved.');}}
 if(cmd==='pack'){requireValue(o.driver&&[30,60,300].includes(+p.seconds)&&clean(p.zone),'Assign a driver, choose a packing time and enter a zone.');
 run("UPDATE orders SET status='Processing',ready=?,zone=? WHERE code=?",now+1000*p.seconds,clean(p.zone),code);log(code,'Processing','Packing started in '+clean(p.zone)+'.');}
 if(cmd==='dispatch'){requireValue(now>=o.ready,'Packing is still underway.');
 const route=routeTo(o.district),eta=now+route.minutes*60000;
 run("UPDATE orders SET status='Dispatched',eta=?,route=? WHERE code=?",eta,route.path.join(' → ')+' · '+route.km+' km',code);log(code,'Dispatched','Warehouse handed the parcel to VAN-01.');}
 if(cmd==='delay'){run('UPDATE orders SET eta=? WHERE code=?',Math.max(now,o.eta)+600000,code);log(code,'Dispatched','Driver reported a 10-minute delay.');}
 if(cmd==='deliver'){requireValue(typeof p.signature==='string'&&/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/=]+$/.test(p.signature)&&p.signature.length<180000,'Capture a recipient signature first.');
 run("UPDATE orders SET status='Delivered',signature=? WHERE code=?",p.signature,code);log(code,'Delivered','Recipient signed. Delivery confirmed.');}
 }}
 db.exec('COMMIT');return {code};
 }catch(e){db.exec('ROLLBACK');throw e}
}
export function state(db,{id,role}){
 const filter=role==='customer'?'WHERE owner=?':role==='driver'?'WHERE driver=?':'';
 const rows=db.prepare('SELECT * FROM orders '+filter+' ORDER BY created DESC, rowid DESC').all(...(filter?[id]:[]));
 for(const o of rows)o.events=history(db,o.code);
 return {role,stock:db.prepare('SELECT available FROM inventory WHERE id=1').get().available,orders:rows};
}
function history(db,code){return db.prepare('SELECT status,note,at FROM events WHERE code=? ORDER BY id DESC').all(code)}
export function track(db,code){const o=db.prepare('SELECT code,status,eta FROM orders WHERE code=?').get(code);requireValue(o,'Shipment not found.');o.events=history(db,code).map(({status,at})=>({status,at}));return o}
