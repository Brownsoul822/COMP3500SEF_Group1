import express from 'express';
import {DatabaseSync} from 'node:sqlite';
import {randomBytes,randomUUID,timingSafeEqual,scryptSync} from 'node:crypto';
import {schema,action,state,track,roles} from './dist/domain.js';
const app=express(),db=new DatabaseSync(process.env.LOGITRACK_DB||'logitrack.db');
db.exec(schema);
const sessions=new Map(),accounts=new Map();
for(const role of roles){
 const password=process.env['PASSWORD_'+role.toUpperCase()]||randomBytes(12).toString('hex');
 if(!process.env['PASSWORD_'+role.toUpperCase()])console.log('Local demo sign-in:',role,password);
 const salt=randomBytes(16);accounts.set(role,{salt,hash:scryptSync(password,salt,32)});
}
app.use(express.json({limit:'220kb'}));
app.get('/runtime.json',(_,res)=>res.json({mode:'server'}));
app.use(express.static('dist'));
app.post('/api/:cmd',(req,res)=>{
 res.set('Cache-Control','no-store');
 if(!req.is('application/json'))return res.sendStatus(415);
 const token=req.headers.cookie?.match(/(?:^|; )lt=([\w-]+)/)?.[1];
 const user=sessions.get(token),{cmd}=req.params,p=req.body||{};
 try{
 if(cmd==='track')return res.json(track(db,String(p.code)));
 if(cmd==='login'){const a=accounts.get(p.role);if(!a||typeof p.password!=='string'||p.password.length>200||!timingSafeEqual(scryptSync(p.password,a.salt,32),a.hash))return res.status(401).json({error:'Sign-in failed.'});
 const key=randomUUID();sessions.delete(token);sessions.set(key,{id:p.role,role:p.role,expires:Date.now()+8*3600000});
 res.cookie('lt',key,{httpOnly:true,sameSite:'strict',secure:process.env.HTTPS_ONLY==='1',maxAge:8*3600000});return res.json({role:p.role})}
 if(cmd==='session')return res.json({role:user&&user.expires>Date.now()?user.role:null});
 if(!user||user.expires<Date.now())return res.status(401).json({error:'Sign in first.'});
 if(cmd==='logout'){sessions.delete(token);res.clearCookie('lt');return res.json({})}
 res.json(cmd==='state'?state(db,user):action(db,user,cmd,p));
 }catch(e){res.status(400).json({error:e.message})}
});
app.listen(process.env.PORT||3000,()=>console.log('LogiTrack ready on port',process.env.PORT||3000));
