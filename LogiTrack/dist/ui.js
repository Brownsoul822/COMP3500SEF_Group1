import {roles,stages,districts} from './domain.js';
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const time=n=>new Intl.DateTimeFormat('en-HK',{timeZone:'Asia/Hong_Kong',dateStyle:'medium',timeStyle:'medium'}).format(n);
const name=r=>r.charAt(0).toUpperCase()+r.slice(1);
let role,request,demo,selectedRole,signCode,ink=false;
const msg=s=>$('msg').textContent=s;
const input=(label,key,extra='')=>'<label>'+label+'<input name="'+key+'" required '+extra+'></label>';
const btn=(cmd,label)=>'<button data-action="'+cmd+'">'+label+'</button>';
function tracking(o){
 const active=stages.indexOf(o.status);
 return '<span class="stamp">'+esc(o.status)+'</span><h3>Shipment <code>'+esc(o.code)+'</code></h3>'+
 (o.district?'<p>'+esc(o.district)+' · '+esc(o.quantity)+' parcel kit(s) · '+esc(o.recipient)+'</p>':'')+
 (o.route?'<p>Demo route · '+esc(o.route)+'</p>':'')+
 (o.eta&&o.status!=='Delivered'?'<p>Estimated arrival · '+time(o.eta)+' HKT</p>':'')+
 '<ol class="steps">'+stages.map((s,i)=>'<li class="'+(i<=active?'done':'')+'">'+s+'</li>').join('')+'</ol>'+
 '<ol class="line">'+o.events.map(e=>'<li><b>'+esc(e.note||e.status)+'</b><small>'+time(e.at)+' HKT · '+esc(e.status)+'</small></li>').join('')+'</ol>';
}
function controls(o){
 const c=[];
 if(role==='operations'&&o.status==='Pending')c.push(btn('approve','Approve order'));
 if(role==='operations'&&o.status==='Approved'&&!o.driver)c.push(btn('assign','Assign VAN-01'));
 if(role==='warehouse'&&o.status==='Approved'&&o.driver)c.push(input('Warehouse zone','zone','value="A1"')+'<label>Packing duration<select name="seconds"><option value="30">30 seconds</option><option value="60">1 minute</option><option value="300">5 minutes</option></select></label>'+btn('pack','Start packing'));
 if(role==='warehouse'&&o.status==='Processing')c.push('<button data-action="dispatch" data-ready="'+o.ready+'">Hand over to driver</button>');
 if(role==='driver'&&o.status==='Dispatched')c.push(btn('delay','Report 10-minute delay'),btn('sign','Capture signature'));
 if((role==='operations'||role==='customer')&&stages.slice(0,3).includes(o.status))c.push(btn('cancel','Cancel order'));
 return c.join('');
}
const districtSelect='<label>Delivery district<select required name="district"><option value="">Choose a district</option>'+Object.entries(districts).map(([r,n])=>'<optgroup label="'+r+'">'+n.map(x=>'<option>'+x+'</option>').join('')+'</optgroup>').join('')+'</select></label>';
function forms(stock){
 let html='<p>Available inventory · <strong>'+stock+' kits</strong>'+(stock<5?' · Low stock':'')+'</p>';
 if(role==='operations'||role==='customer')html+='<details class="panel"><summary><b>Create shipment</b></summary><form data-cmd="create"><div class="grid">'+input('Recipient','recipient')+input('Contact details','contact')+districtSelect+input('Full address','address')+input('Parcel kits','quantity','type="number" min="1" max="10000" value="5"')+'<label>Demo payment<select name="payment"><option value="authorized">Authorized</option><option>Declined</option></select></label></div><p><button class="primary">Place order</button></p></form></details>';
 if(role==='admin')html+='<form class="panel" data-cmd="restock">'+input('Add inventory','quantity','type="number" min="1" max="10000" value="5"')+'<p><button>Add stock</button></p></form>';
 return html;
}
async function render(){
 $('roles').innerHTML=roles.map(r=>'<button class="'+(role===r?'active':'')+'" data-role="'+r+'">'+name(r)+'</button>').join('');
 $('title').textContent=role?name(role)+' shipments':'Staff sign-in';
 $('logout').hidden=demo||!role;
 if(!role){$('forms').innerHTML='<form class="panel" data-cmd="login"><h2>'+name(selectedRole||'operations')+'</h2>'+input('Password','password','type="password" autocomplete="current-password"')+'<p><button>Sign in</button></p></form>';$('shipments').innerHTML='';return}
 const s=await request('state');$('forms').innerHTML=forms(s.stock);
 $('shipments').innerHTML=s.orders.map(o=>'<article data-code="'+esc(o.code)+'">'+tracking(o)+'<div class="bar">'+controls(o)+'</div>'+
 (o.address?'<details><summary>Delivery details</summary><p>'+esc(o.address)+' · '+esc(o.contact)+'</p>'+
 (o.signature?'<img alt="Recipient signature" src="'+esc(o.signature)+'">':'')+'</details>':'')+'</article>').join('')||'<article>No shipments for this role yet.</article>';
 tick();
}
function tick(){document.querySelectorAll('[data-ready]').forEach(b=>{const n=Math.max(0,Math.ceil((+b.dataset.ready-Date.now())/1000));b.disabled=!!n;b.textContent=n?'Packing · '+n+'s remaining':'Hand over to driver'})}
setInterval(tick,500);
async function guard(fn){try{await fn()}catch(e){msg(e.message)}}
document.addEventListener('click',e=>guard(async()=>{
 const b=e.target.closest('button');if(!b)return;
 if(b.dataset.role){selectedRole=b.dataset.role;if(demo){role=(await request('login',{role:selectedRole})).role}else{if(role)await request('logout');role=null}msg('');await render();return}
 if(b.id==='logout'){await request('logout');role=null;await render();return}
 if(b.id==='find'){const o=await request('track',{code:$('lookup').value.trim().toUpperCase()});$('title').textContent='Parcel timeline';$('forms').innerHTML='';$('shipments').innerHTML='<article>'+tracking(o)+'</article>';msg('');return}
 if(!b.dataset.action)return;
 const card=b.closest('article'),code=card.dataset.code,cmd=b.dataset.action;
 if(cmd==='sign'){signCode=code;clear();$('sign').showModal();return}
 const data={code};card.querySelectorAll('[name]').forEach(el=>data[el.name]=el.value);
 await request(cmd,data);msg('Shipment updated.');await render();
}));
document.addEventListener('submit',e=>{const cmd=e.target.dataset.cmd;if(!cmd)return;e.preventDefault();guard(async()=>{
 const p=Object.fromEntries(new FormData(e.target));if(cmd==='login')p.role=selectedRole||'operations';
 const r=await request(cmd,p);if(cmd==='login')role=r.role;
 msg(cmd==='create'?'Shipment recorded: '+r.code:'Saved.');await render();
})});
const pad=$('pad'),ctx=pad.getContext('2d');let drawing=false;
function clear(){ctx.clearRect(0,0,pad.width,pad.height);ink=false}
function pos(e){let r=pad.getBoundingClientRect();return [(e.clientX-r.left)*pad.width/r.width,(e.clientY-r.top)*pad.height/r.height]}
pad.onpointerdown=e=>{pad.setPointerCapture(e.pointerId);drawing=true;ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(...pos(e))};
pad.onpointermove=e=>{if(drawing){ctx.lineTo(...pos(e));ctx.stroke();ink=true}};
pad.onpointerup=pad.onpointercancel=()=>drawing=false;$('clear').onclick=clear;
$('confirm').onclick=()=>guard(async()=>{if(!ink){msg('Draw a signature before confirming.');return}await request('deliver',{code:signCode,signature:pad.toDataURL()});$('sign').close();msg('Delivery confirmed.');await render()});
guard(async()=>{demo=(await (await fetch('runtime.json')).json()).mode==='demo';
 request=demo?await (await import('./demo.js')).demo():async(cmd,p={})=>{const res=await fetch('/api/'+cmd,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(p)});const data=await res.json();if(!res.ok)throw Error(data.error||'Request failed');return data};
 $('mode').textContent=demo?'Teacher demo · Choose a role. Sample shipments are saved in this browser.':'Shared workspace · Sign in with your assigned account.';
 role=(await request('session')).role;await render();
});
