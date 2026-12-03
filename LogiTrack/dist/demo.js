import {schema,action,state,track,roles} from './domain.js';
export async function demo(){
 await new Promise((ok,fail)=>{const s=document.createElement('script');s.src='assets/sql-wasm.js';s.onload=ok;s.onerror=fail;document.head.append(s)});
 const SQL=await initSqlJs({locateFile:()=> 'assets/sql-wasm.wasm'});
 const key='logitrack-teacher-v2',raw=localStorage.getItem(key);
 const database=new SQL.Database(raw?Uint8Array.from(atob(raw),c=>c.charCodeAt(0)):undefined);
 const db={exec:s=>database.run(s),prepare(sql){
 function rows(args){const st=database.prepare(sql);try{st.bind(args);const result=[];while(st.step())result.push(st.getAsObject());return result}finally{st.free()}}
 return {all:(...p)=>rows(p),get:(...p)=>rows(p)[0],run:(...p)=>database.run(sql,p)}
 }};
 function save(){const a=database.export();let str='';for(let i=0;i<a.length;i+=16384)str+=String.fromCharCode(...a.subarray(i,i+16384));localStorage.setItem(key,btoa(str))}
 db.exec(schema);
 if(!raw){const t=Date.now()-7*60000;const {code}=action(db,{id:'customer',role:'customer'},'create',{quantity:2,district:'Kwun Tong',recipient:'Demo recipient',address:'Example building, Yau Tong',contact:'Demo contact',payment:'authorized'},t);
 action(db,{id:'operations',role:'operations'},'approve',{code},t+60000);save()}
 let role='operations';return async(path,p)=>{if(path==='session')return {role};if(path==='login'){if(!roles.includes(p.role))throw Error('Unknown role');role=p.role;return {role}}if(path==='state')return state(db,{role,id:role});if(path==='track')return track(db,p.code);const result=action(db,{role,id:role},path,p);save();return result}
}
