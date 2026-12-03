import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {action,state,schema,track,districts} from '../dist/domain.js';
import {routeTo} from '../dist/route.js';
const form={recipient:'Demo',contact:'Test contact',address:'Example building',quantity:5,payment:'authorized',district:'Kwun Tong'};
function setup(){const db=new DatabaseSync(':memory:');db.exec(schema);return {db,doit:(role,cmd,p,t)=>action(db,{role,id:role},cmd,p,t)}}
test('Timed delivery with proof and public timeline',()=>{
 const {db,doit}=setup();const {code}=doit('customer','create',form,1000);
 assert.equal(state(db,{role:'admin'}).stock,15);
 doit('operations','approve',{code},2000);doit('operations','assign',{code},3000);
 assert.equal(track(db,code).status,'Approved');doit('warehouse','pack',{code,zone:'A1',seconds:30},4000);
 assert.throws(()=>doit('warehouse','dispatch',{code},33999));doit('warehouse','dispatch',{code},34000);
 assert.throws(()=>doit('driver','deliver',{code}));doit('driver','deliver',{code,signature:'data:image/png;base64,iVBORw0KGgoTest'},36000);
 assert.equal(track(db,code).status,'Delivered');assert.equal(track(db,code).signature,undefined);
});
test('Shortage, cancellation and role restrictions',()=>{
 const {db,doit}=setup();const {code}=doit('customer','create',{...form,quantity:21});
 assert.equal(track(db,code).status,'Cancelled');assert.equal(state(db,{role:'admin'}).stock,20);
 const o=doit('customer','create',form);assert.throws(()=>doit('driver','approve',o));doit('customer','cancel',o);
 assert.throws(()=>doit('customer','cancel',o));assert.equal(state(db,{role:'admin'}).stock,20);
});
test('Busy vehicle and retry',()=>{const {db,doit}=setup();let a=doit('customer','create',form),b=doit('customer','create',form);
 for(const o of [a,b]){doit('operations','approve',o);doit('operations','assign',o)}
 assert.match(state(db,{role:'operations'}).orders.find(x=>x.code===b.code).events[0].note,/busy/);
 doit('operations','cancel',a);doit('operations','assign',b);
 assert.equal(state(db,{role:'driver',id:'driver'}).orders[0].code,b.code)});
test('All 18 districts have an estimated route',()=>{const all=Object.values(districts).flat();assert.equal(all.length,18);for(const d of all)assert.ok(routeTo(d).minutes>0)});
