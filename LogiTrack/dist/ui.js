import {roles,stages,districts,customers} from './domain.js';
import {localities} from './route.js';

const $ = id => document.getElementById(id);
const esc = value => String(value ?? '').replace(/[&<>"']/g, char =>
  ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const formatter = new Intl.DateTimeFormat('en-HK',{timeZone:'Asia/Hong_Kong',dateStyle:'medium',timeStyle:'medium'});
const time = value => formatter.format(value) + ' HKT';
const title = role => role[0].toUpperCase() + role.slice(1);
const input = (label,key,attrs = '',help = '') =>
  `<label>${label}<input name="${key}" ${attrs}>${help ? '<small>' + help + '</small>' : ''}<small class="field-error"></small></label>`;
const button = (action,label,style = '') => `<button type="button" class="${style}" data-action="${action}">${label}</button>`;
const accountOptions = entries => entries.map(({id,label}) => `<option value="${id}">${label}</option>`).join('');
const districtOptions = Object.entries(districts).map(([group,items]) =>
  `<optgroup label="${group}">${items.map(item => `<option>${item}</option>`).join('')}</optgroup>`).join('');
const estimate = order => order.status === 'Delivered'
  ? 'Delivered at ' + time(order.events.find(event => event.type === 'delivered')?.at || order.events[0]?.at || order.created)
  : order.status === 'Cancelled' ? 'Delivery cancelled'
    : order.eta ? 'Estimated arrival · ' + time(order.eta) : 'Estimated arrival available after dispatch';

let role, account, request, demoMode, model, lookupSequence = 0, stateSequence = 0;
let signing, ink = false, drawing = false, submittingSignature = false;
const opened = new Set();
const pendingCards = new Set();
const msg = text => { $('msg').textContent = text; };

function trackingView(order) {
  const reached = Math.max(stages.indexOf(order.status), ...order.events.map(event => stages.indexOf(event.status)));
  return `<span class="stamp ${esc(order.status.toLowerCase())}">${esc(order.status)}</span>
    <h3>${esc(estimate(order))}</h3>
    <p>Shipment <code>${esc(order.code)}</code> ${button('copy','Copy tracking number')}</p>
    <p><strong>Latest update</strong> · ${esc(order.events[0]?.description || order.status)}</p>
    ${order.route ? `<p>Demo route · ${esc(order.route)} · ${order.route_level === 'locality' ? 'Locality estimate' : 'District-level estimate'}</p>` : ''}
    <ol class="steps" aria-label="Shipment progress">${stages.map((stage,index) => {
      const current = index === reached && order.status !== 'Cancelled';
      return `<li class="${index <= reached ? 'done' : ''}" ${current ? 'aria-current="step"' : ''}>${index <= reached && !current ? '✓ ' : ''}${stage}
        <small>${current ? 'Current step' : index <= reached ? 'Completed' : 'Not started'}</small></li>`;
    }).join('')}</ol>
    ${order.status === 'Cancelled' ? '<p class="termination">Shipment ended · Cancelled</p>' : ''}
    <h3>Tracking history</h3><ol class="line">${order.events.map(event =>
      `<li><b>${esc(event.description)}</b><small>${time(event.at)} · ${esc(event.status)}</small></li>`).join('')}</ol>`;
}

function workspaceForms() {
  if (!role) {
    const accounts = accountOptions(customers) + roles.filter(value => value !== 'customer')
      .map(value => `<option value="${value}">${title(value)}</option>`).join('');
    return `<form class="panel" data-cmd="login"><label>Account<select name="account">${accounts}</select></label>
      ${input('Password (required)','password','type="password" required autocomplete="current-password"')}
      <button class="primary">Sign in</button></form>`;
  }
  if (role === 'admin') return `<form class="panel" data-cmd="restock">
    ${input('Stock to add (required)','quantity','required type="number" min="1" max="10000" value="5"')}
    <button class="primary">Add stock</button></form>`;
  if (!['customer','operations'].includes(role)) return '';
  return `<details class="panel" ${role === 'customer' ? 'open' : ''}><summary><b>Create shipment</b></summary>
    <form data-cmd="create"><div class="grid">
    ${role === 'operations' ? `<label>Customer account (required)<select name="customer" required><option value="">Choose a customer</option>${accountOptions(demoMode ? customers.slice(0,1) : customers)}</select></label>` : ''}
    ${input('Recipient (required)','recipient','required maxlength="240"')}
    ${input('Contact details (required)','contact','required maxlength="240"')}
    <label>Delivery district (required)<select required name="district"><option value="">Choose a district</option>${districtOptions}</select><small>Select the district for the delivery estimate.</small></label>
    ${input('Locality / area','locality','list="localities" maxlength="240" placeholder="e.g. Yau Tong"','Choose a suggestion or enter your own area.')}
    <datalist id="localities"></datalist>
    ${input('Street and building (required)','address','required maxlength="240" placeholder="e.g. 8 Ko Chiu Road"','Used by the driver to find the delivery address.')}
    ${input('Floor / flat','unit','maxlength="240" placeholder="e.g. 12/F, Flat B"')}
    ${input('Parcel kits (required)','quantity','required type="number" min="1" max="10000" value="5"')}
    <label>Demo payment<select name="payment"><option value="authorized">Authorized</option><option value="declined">Declined</option></select><small class="field-error"></small></label>
    </div><p><button class="primary">Place order</button></p></form></details>`;
}

function controls(order) {
  const actions = [];
  if (role === 'operations' && order.status === 'Pending') actions.push(button('approve','Approve order','primary'));
  if (role === 'operations' && order.status === 'Approved' && !order.driver) actions.push(button('assign','Assign VAN-01','primary'));
  if (role === 'warehouse' && order.status === 'Approved') {
    actions.push(input('Warehouse zone (required)','zone','required value="A1" maxlength="240"'),
      '<label>Packing time<select name="seconds"><option value="30">30 seconds</option><option value="60">1 minute</option><option value="300">5 minutes</option></select></label>',
      button('pack','Start packing','primary'));
  }
  if (role === 'warehouse' && order.status === 'Processing') actions.push(`<button class="primary" data-action="dispatch" data-ready="${order.ready}">Hand over to driver</button>`);
  if (role === 'driver' && order.status === 'Dispatched') actions.push(button('sign','Capture signature','primary'),button('delay','Report delay'));
  if (['operations','customer'].includes(role) && stages.slice(0,3).includes(order.status)) actions.push(button('cancel','Cancel order','secondary-danger'));
  if (role === 'operations' && !customers.some(customer => customer.id === order.owner)) {
    actions.push(`<label>Customer for this legacy shipment<select name="customer"><option value="">Choose a customer</option>${accountOptions(demoMode ? customers.slice(0,1) : customers)}</select></label>`,
      button('linkCustomer','Link customer'));
  }
  return actions.join('');
}

function card(order) {
  const expanded = opened.has(order.code);
  const recent = order.events[0];
  const group = role === 'warehouse' ? '<p data-packing-summary>' + (order.status === 'Approved' ? 'Ready to pack' : 'Packing') + '</p>' : '';
  return `<article data-code="${esc(order.code)}">
    <span class="stamp ${esc(order.status.toLowerCase())}">${esc(order.status)}</span>
    <h3><code>${esc(order.code)}</code></h3>
    <p>${esc([order.district,order.locality].filter(Boolean).join(' · '))}</p>
    <p>${esc(estimate(order))}</p>
    <small>${recent ? esc(recent.description) + ' · ' + time(recent.at) : ''}</small>
    ${role === 'driver' ? `<address>${esc([order.recipient,order.address,order.unit].filter(Boolean).join(' · '))}
      <br>${esc(order.contact)}${order.route ? '<br>Demo route · ' + esc(order.route) + ' · ' + (order.route_level === 'locality' ? 'Locality estimate' : 'District-level estimate') : ''}</address>` : ''}
    ${role === 'warehouse' ? `${group}<p>${order.quantity} kits · ${esc(order.zone || 'Zone not set')} · VAN-01</p>` : ''}
    ${role === 'operations' && order.driver ? '<p>VAN-01 · Driver</p>' : ''}
    ${order.cancel_reason === 'shortage' || recent?.type === 'shortage' ? '<p>Order cancelled — insufficient stock</p>' : ''}
    <div class="bar">${controls(order)}${button('details',expanded ? 'Hide tracking' : 'View tracking')}</div>
    ${expanded ? `<div class="tracking-detail">${trackingView(order)}
      ${order.status === 'Delivered' && role !== 'warehouse' ? button('proof','View signature') + '<div class="proof"></div>' : ''}</div>` : ''}
  </article>`;
}

function renderOrders() {
  if (!model || !role) return;
  if (role === 'admin') {
    $('shipments').innerHTML = '<h2>Recent stock adjustments</h2>' + (model.adjustments.map(item =>
      `<article><strong>+${item.quantity} kits</strong> · ${item.before} → ${item.after}<br><small>${esc(item.actor)} · ${time(item.at)}</small></article>`).join('') || '<p>No stock adjustments yet.</p>');
    return;
  }
  const filterStatus = $('filter-status')?.value || '';
  const query = $('filter-query')?.value.trim().toUpperCase() || '';
  const orders = model.orders.filter(order => (!filterStatus || filterStatus === order.status) && order.code.includes(query));
  const drafts = new Map([...$('shipments').querySelectorAll('article[data-code]')].map(element =>
    [element.dataset.code,[...element.querySelectorAll('[name]')].map(field => [field.name,field.value])]));
  const showing = (heading,items) => items.length ? '<h2>' + heading + '</h2>' + items.map(card).join('') : '';
  let html;
  if (role === 'operations') html =
    showing('Awaiting approval',orders.filter(order => order.status === 'Pending')) +
    showing('Awaiting vehicle',orders.filter(order => order.status === 'Approved' && !order.driver)) +
    showing('Processed by operations',orders.filter(order => order.status !== 'Pending' && (order.status !== 'Approved' || order.driver)));
  else if (role === 'driver') html = showing('Deliveries to complete',orders.filter(order => order.status === 'Dispatched')) +
    showing('Completed deliveries',orders.filter(order => order.status === 'Delivered'));
  else html = orders.map(card).join('');
  $('shipments').innerHTML = html || (query || filterStatus ? '<p>No shipments match these filters.</p><button id="clear-filters">Clear filters</button>' : '<p>No shipments for this workspace yet.</p>');
  for (const element of $('shipments').querySelectorAll('article[data-code]')) {
    for (const [name,value] of drafts.get(element.dataset.code) || []) {
      const field = element.querySelector('[name="' + name + '"]');
      if (field) field.value = value;
    }
    if (pendingCards.has(element.dataset.code)) for (const item of element.querySelectorAll('button')) item.disabled = true;
  }
  tick();
}

function workspace() {
  model = null;
  opened.clear();
  $('title').textContent = role ? title(role) + ' workspace' : 'Sign in to your workspace';
  $('logout').hidden = demoMode || !role;
  $('refresh-bar').hidden = !role;
  $('forms').innerHTML = workspaceForms();
  $('inventory').innerHTML = '';
  $('shipments').innerHTML = '';
  $('filters').innerHTML = ['customer','operations'].includes(role) ? `<h2>${role === 'customer' ? 'My shipments' : 'Find orders'}</h2>
    <div class="grid panel"><label>Search tracking numbers<input id="filter-query" autocomplete="off"></label>
    <label>Status<select id="filter-status"><option value="">All statuses</option>${[...stages,'Cancelled'].map(status => `<option>${status}</option>`).join('')}</select></label></div>` : '';
  if (demoMode) $('roles').value = role;
}

async function refresh() {
  if (!role) return;
  const sequence = ++stateSequence, current = role, identity = account;
  const next = await request('state');
  if (sequence !== stateSequence || current !== role || identity !== account) return;
  model = next;
  $('updated').textContent = 'Last updated · ' + time(model.updated);
  $('warning').hidden = !model.warning;
  $('warning').textContent = model.warning || '';
  $('inventory').innerHTML = model.stock == null ? '' : '<p class="panel">Available inventory · <strong>' +
    model.stock + ' kits</strong>' + (model.stock < 5 ? ' · Low stock' : '') + '</p>';
  renderOrders();
}

async function lookup(code) {
  const sequence = ++lookupSequence;
  $('workspace').hidden = true;
  $('tracking').hidden = false;
  $('track-result').innerHTML = '';
  $('track-result').textContent = 'Looking up ' + code + '…';
  msg('');
  try {
    const order = await request('track',{code});
    if (sequence !== lookupSequence) return;
    $('track-result').innerHTML = `<article data-code="${esc(order.code)}">${trackingView(order)}</article>`;
  } catch (error) {
    if (sequence === lookupSequence) $('track-result').textContent = error.message;
  }
}

function back(focus = true) {
  ++lookupSequence;
  $('tracking').hidden = true;
  $('track-result').textContent = '';
  $('workspace').hidden = false;
  if (focus) $('title').focus();
}

function confirmAction(heading,body,label) {
  const dialog = $('decision');
  $('decision-title').textContent = heading;
  $('decision-body').textContent = body;
  $('decision-yes').textContent = label;
  dialog.returnValue = '';
  dialog.showModal();
  return new Promise(resolve => dialog.addEventListener('close', () => resolve(dialog.returnValue === 'yes'),{once:true}));
}
function tick() {
  for (const item of document.querySelectorAll('[data-ready]')) {
    const n = Math.max(0,Math.ceil((+item.dataset.ready - Date.now())/1000));
    item.disabled = !!n || pendingCards.has(item.closest('article').dataset.code);
    item.textContent = n ? 'Packing · ' + n + 's left' : 'Hand over to driver';
    item.closest('article').querySelector('[data-packing-summary]').textContent = n ? 'Packing' : 'Ready for handover';
  }
}
setInterval(tick,500);
const guard = async task => { try { await task(); } catch (error) { msg(error.message); } };

$('lookup-form').onsubmit = event => {
  event.preventDefault();
  if (request) void lookup($('lookup').value.trim().toUpperCase());
};
$('sample').onclick = () => guard(async () => {
  const code = (await request('sample')).code;
  $('lookup').value = code;
  await lookup(code);
});
$('back').onclick = () => back();
$('refresh').onclick = () => guard(refresh);
window.addEventListener('focus', () => { if (request && role) void guard(refresh); });
$('logout').onclick = () => guard(async () => {
  await request('logout');
  role = account = null;
  back(false);
  msg('');
  workspace();
});
$('roles').onchange = () => guard(async () => {
  ({role} = await request('login',{role:$('roles').value}));
  msg('');
  back(false);
  workspace();
  await refresh();
});
$('reset').onclick = () => guard(async () => {
  if (!await confirmAction('Reset demo?','This clears the shipments and changes saved for this demo in this browser.','Reset demo')) return;
  await request('reset');
  back(false);
  msg('Demo reset.');
  await refresh();
});
$('filters').addEventListener('input',renderOrders);
$('forms').addEventListener('change',event => {
  if (event.target.name === 'district') $('localities').innerHTML =
    (localities[event.target.value] || []).map(area => `<option value="${esc(area)}"></option>`).join('');
});
$('forms').addEventListener('invalid',event => {
  const field = event.target.closest('label')?.querySelector('.field-error');
  if (field) field.textContent = event.target.validationMessage;
},true);
$('forms').addEventListener('input',event => {
  const field = event.target.closest('label')?.querySelector('.field-error');
  if (field) field.textContent = '';
});

const requestIds = new WeakMap();
$('forms').addEventListener('submit',event => {
  event.preventDefault();
  const form = event.target, cmd = form.dataset.cmd, submit = form.querySelector('button');
  if (submit.disabled) return;
  void guard(async () => {
    submit.disabled = true;
    try {
      const data = Object.fromEntries(new FormData(form));
      if (['create','restock'].includes(cmd)) {
        const key = JSON.stringify(data);
        if (requestIds.get(form)?.key !== key) requestIds.set(form,{key,id:crypto.randomUUID()});
        data.requestId = requestIds.get(form).id;
      }
      const result = await request(cmd,data);
      requestIds.delete(form);
      if (cmd === 'login') {
        role = result.role;
        account = result.id;
        workspace();
        msg('');
      } else if (cmd === 'create') {
        if (result.reason === 'shortage') {
          const text = 'Requested ' + result.quantity + ' kits · ' + result.available + ' available.';
          form.elements.quantity.closest('label').querySelector('.field-error').textContent = text;
          msg('Order cancelled — insufficient stock. ' + text + ' ' + result.code);
        } else {
          form.reset();
          msg('Shipment created · ' + result.code + ' ');
          $('msg').insertAdjacentHTML('beforeend', `<button type="button" data-action="copy" data-copy="${esc(result.code)}">Copy tracking number</button>`);
        }
      } else msg('Stock updated · ' + result.before + ' → ' + result.after + ' kits.');
      await refresh();
    } catch (error) {
      if (cmd === 'create' && form.elements.payment?.value === 'declined') {
        form.elements.payment.closest('label').querySelector('.field-error').textContent = error.message;
      }
      throw error;
    } finally {
      submit.disabled = false;
    }
  });
});

document.addEventListener('click',event => {
  const target = event.target.closest('button');
  if (!target) return;
  if (target.id === 'clear-filters') {
    $('filter-query').value = $('filter-status').value = '';
    renderOrders();
    $('filter-query').focus();
    return;
  }
  const cmd = target.dataset.action, parent = target.closest('article'), code = parent?.dataset.code || target.dataset.copy;
  if (!cmd) return;
  void guard(async () => {
    if (cmd === 'copy') {
      try { await navigator.clipboard.writeText(code); msg('Tracking number copied · ' + code); }
      catch { msg('Tracking number · ' + code); $('lookup').value = code; $('lookup').select(); }
      return;
    }
    if (cmd === 'details') {
      if (opened.has(code)) opened.delete(code); else opened.add(code);
      renderOrders();
      $('shipments').querySelector(`[data-code="${code}"] [data-action="details"]`)?.focus();
      return;
    }
    if (cmd === 'proof') {
      const {signature} = await request('proof',{code});
      parent.querySelector('.proof').innerHTML = signature && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(signature)
        ? '<img alt="Recipient signature" src="' + esc(signature) + '">' : '<p>No signature available.</p>';
      return;
    }
    if (cmd === 'sign') {
      signing = code;
      clearPad();
      $('sign-error').textContent = '';
      $('sign').showModal();
      return;
    }
    if (pendingCards.has(code)) return;
    const order = model.orders.find(item => item.code === code);
    const data = {code};
    for (const field of parent.querySelectorAll('[name]')) data[field.name] = field.value;
    if (cmd === 'pack' && !parent.querySelector('[name="zone"]').reportValidity()) return;
    if (cmd === 'cancel') {
      if (!await confirmAction('Cancel shipment?',code + ' · ' + order.status + ' · ' + order.quantity + ' kits will return to inventory.','Cancel order')) return;
      data.expectedStatus = order.status;
    }
    if (cmd === 'delay' && !await confirmAction('Report delivery delay?', 'Add 10 minutes to the delivery estimate for ' + code + '.', 'Report delay')) return;
    pendingCards.add(code);
    for (const item of parent.querySelectorAll('button')) item.disabled = true;
    try {
      const result = await request(cmd,data);
      msg(result.outcome === 'waiting' ? 'Waiting for vehicle. VAN-01 is busy. Try again after the current shipment is completed or cancelled.'
        : result.outcome === 'assigned' ? 'Vehicle assigned · VAN-01 · Driver'
          : cmd === 'delay' ? 'Delay reported · New ETA ' + time(result.eta)
            : cmd === 'cancel' ? 'Order cancelled · ' + result.released + ' kits returned.'
              : 'Shipment updated.');
    } finally {
      pendingCards.delete(code);
      const current = $('shipments').querySelector(`[data-code="${CSS.escape(code)}"]`);
      for (const item of current?.querySelectorAll('button') || []) item.disabled = false;
      tick();
    }
    await refresh();
  });
});

const pad = $('pad'), ctx = pad.getContext('2d');
function clearPad() {
  ctx.clearRect(0,0,pad.width,pad.height);
  ink = false;
  $('confirm').disabled = true;
}
function point(event) {
  const rect = pad.getBoundingClientRect();
  return [(event.clientX - rect.left) * pad.width / rect.width,(event.clientY - rect.top) * pad.height / rect.height];
}
pad.onpointerdown = event => {
  if (submittingSignature) return;
  pad.setPointerCapture(event.pointerId);
  drawing = true;
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(...point(event));
};
pad.onpointermove = event => {
  if (!drawing || submittingSignature) return;
  ctx.lineTo(...point(event));
  ctx.stroke();
  ink = true;
  $('confirm').disabled = false;
};
pad.onpointerup = pad.onpointercancel = () => { drawing = false; };
$('clear').onclick = clearPad;
$('sign').addEventListener('cancel',event => { if (submittingSignature) event.preventDefault(); });
$('sign').addEventListener('close',() => {
  $('shipments').querySelector(`[data-code="${signing}"] [data-action="sign"]`)?.focus();
});
$('confirm').onclick = async () => {
  if (!ink || submittingSignature) return;
  submittingSignature = true;
  $('confirm').disabled = $('clear').disabled = $('close-sign').disabled = true;
  $('sign-error').textContent = '';
  try {
    await request('deliver',{code:signing,signature:pad.toDataURL()});
    $('sign').close();
    msg('Delivery confirmed.');
    await guard(refresh);
    $('title').focus();
  } catch (error) {
    $('sign-error').textContent = error.message;
  } finally {
    submittingSignature = false;
    $('confirm').disabled = !ink;
    $('clear').disabled = $('close-sign').disabled = false;
  }
};

void guard(async () => {
  demoMode = (await (await fetch('./runtime.json')).json()).mode === 'demo';
  request = demoMode ? await (await import('./demo.js')).demo() : async (cmd,p = {}) => {
    const response = await fetch('./api/' + cmd,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(p)});
    const data = await response.json();
    if (!response.ok) throw Error(data.error || 'Request failed.');
    return data;
  };
  $('role-picker').hidden = $('sample').hidden = $('reset').hidden = !demoMode;
  $('roles').innerHTML = roles.map(value => `<option value="${value}">${title(value)}</option>`).join('');
  $('mode').textContent = demoMode ? 'Teacher demo · Assign in Operations, pack in Warehouse, sign in Driver, then check in Customer.'
    : 'Shared Server · Your account controls which shipments you can access.';
  ({role,id:account} = await request('session'));
  workspace();
  await refresh();
});
