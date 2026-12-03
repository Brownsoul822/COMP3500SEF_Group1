import {migrate,action,state,track,proof,roles} from './domain.js';

export async function demo() {
  await new Promise((resolve,reject) => {
    const script = document.createElement('script');
    script.src = './assets/sql-wasm.js';
    script.onload = resolve;
    script.onerror = () => reject(Error('The demo database could not load. Reload the page and try again.'));
    document.head.append(script);
  });
  const SQL = await globalThis.initSqlJs({locateFile: () => './assets/sql-wasm.wasm'});
  const key = 'logitrack-teacher-v2';
  let database, saved, sample, warning, corrupt = false, memoryOnly = !navigator.locks;
  let role = 'operations';
  const db = {
    exec: sql => database.run(sql),
    prepare(sql) {
      function rows(args) {
        const statement = database.prepare(sql);
        try {
          statement.bind(args);
          const result = [];
          while (statement.step()) result.push(statement.getAsObject());
          return result;
        } finally {
          statement.free();
        }
      }
      return {all: (...p) => rows(p), get: (...p) => rows(p)[0], run: (...p) => database.run(sql,p)};
    },
  };
  const locked = task => navigator.locks ? navigator.locks.request(key,task) : task();
  function open(raw) {
    const replacement = new SQL.Database(raw ? Uint8Array.from(atob(raw), char => char.charCodeAt(0)) : undefined);
    database?.close();
    database = replacement;
    migrate(db);
  }
  function seed() {
    const when = Date.now() - 7 * 60000;
    ({code: sample} = action(db,{id:'customer',role:'customer'},'create',{
      quantity:2,district:'Kwun Tong',locality:'Yau Tong',recipient:'Demo recipient',
      address:'Example building',contact:'Demo contact',payment:'authorized',
    },when));
    action(db,{id:'operations',role:'operations'},'approve',{code:sample},when + 60000);
    db.exec('CREATE TABLE IF NOT EXISTS demo_sample(code TEXT)');
    db.prepare('INSERT INTO demo_sample VALUES(?)').run(sample);
  }
  function save() {
    const bytes = database.export();
    let encoded = '';
    for (let i = 0; i < bytes.length; i += 16384) encoded += String.fromCharCode(...bytes.subarray(i,i+16384));
    const next = btoa(encoded);
    try {
      if (memoryOnly) throw Error();
      localStorage.setItem(key,next);
      saved = next;
    } catch {
      memoryOnly = true;
      warning = 'Changes are available in this tab only. Reloading will lose unsaved work. Enable browser storage and reset the demo to save again.';
    }
  }
  function sync(initial = false) {
    if (memoryOnly && !initial) return;
    let raw;
    try { raw = localStorage.getItem(key); }
    catch { memoryOnly = true; }
    if (!initial && raw === saved) return;
    saved = raw;
    if (raw) {
      try { open(raw); }
      catch {
        corrupt = true;
        memoryOnly = true;
        warning = 'Saved demo data could not be opened. You can try the sample in this tab. Use Reset demo to replace the saved data.';
        open();
        seed();
        return;
      }
      db.exec('CREATE TABLE IF NOT EXISTS demo_sample(code TEXT)');
      sample = db.prepare('SELECT code FROM demo_sample LIMIT 1').get()?.code ||
        db.prepare('SELECT code FROM orders ORDER BY created,rowid LIMIT 1').get()?.code;
    } else {
      open();
      seed();
      save();
    }
    if (memoryOnly) warning ||= 'Changes are available in this tab only. Reloading will lose unsaved work. Use a browser with storage and tab locking enabled.';
  }
  await locked(() => sync(true));
  return (path,p = {}) => locked(() => {
    sync();
    if (path === 'session') return {role};
    if (path === 'login') {
      if (!roles.includes(p.role)) throw Error('Unknown role.');
      role = p.role;
      return {role};
    }
    if (path === 'reset') {
      memoryOnly = !navigator.locks;
      corrupt = false;
      warning = '';
      open();
      seed();
      save();
      return {};
    }
    if (path === 'sample') {
      if (!sample) throw Error('No sample is available. Use Reset demo to restore it.');
      return {code:sample};
    }
    const user = {role,id:role};
    if (path === 'state') return {...state(db,user),warning,corrupt};
    if (path === 'track') return track(db,p.code);
    if (path === 'proof') return proof(db,user,p.code);
    const result = action(db,user,path,p);
    save();
    return result;
  });
}
