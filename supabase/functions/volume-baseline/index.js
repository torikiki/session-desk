// Return at most 14 prior session volumes for one broker-clock interval.
const root = Deno.env.get('SUPABASE_URL') + '/storage/v1';
const serverKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const symbols = new Set(['EURUSD.i', 'NDX100', 'XAUUSD', 'SPX500', 'USOUSD']);
const frames = {M1:1, M5:5, M15:15, M30:30, H1:60, H4:240, D1:1440};
const day = 86400000, minute = 60000, lookback = 45 * day;
const pages = new Map(), chunks = new Map();
const cors = {'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, apikey','Access-Control-Allow-Methods':'GET, OPTIONS'};

async function cached(map, key, ttl, max, load) {
  const prior = map.get(key);
  if (prior && prior.until > Date.now()) return prior.value;
  if (map.size >= max) map.delete(map.keys().next().value);
  const entry = {until:Date.now()+ttl, value:load()};
  map.set(key, entry);
  try { return await entry.value; }
  catch (e) { if (map.get(key) === entry) map.delete(key); throw e; }
}

async function listChunks(symbol, tf) {
  const prefix = symbol + '_' + tf + '_';
  return cached(pages, prefix, 90000, 32, async () => {
    const files = [];
    for (let offset=0; ; offset+=100) {
      const res = await fetch(root+'/object/list/session-desk', {method:'POST',
        headers:{apikey:serverKey, Authorization:'Bearer '+serverKey, 'Content-Type':'application/json'},
        body:JSON.stringify({prefix:'history', search:prefix, limit:100, offset, sortBy:{column:'name',order:'desc'}})});
      if (!res.ok) throw Error('Archive index unavailable');
      const items = await res.json();
      for (const {name} of items) {
        if (!name.startsWith(prefix)) continue;
        const bounds = /^(\d+)-(\d+)\.csv$/.exec(name.slice(prefix.length));
        if (bounds) files.push({name, start:+bounds[1]*1000, end:+bounds[2]*1000});
      }
      if (items.length < 100) break;
    }
    return files;
  });
}

async function readChunk(file, symbol, tf) {
  return cached(chunks, file.name, 600000, 12, async () => {
    const res = await fetch(root+'/object/public/session-desk/history/'+encodeURIComponent(file.name));
    if (!res.ok) throw Error('Archive chunk unavailable');
    const lines = (await res.text()).trim().split(/\r?\n/);
    const cols = lines.shift().replace(/^\uFEFF/,'').split(',');
    const [sym, frame, time, vol] = ['symbol','timeframe','broker_time','tick_volume'].map(c=>cols.indexOf(c));
    if ([sym, frame, time, vol].includes(-1)) throw Error('Unsupported archive format');
    const bars = new Map();
    for (const line of lines) {
      const row = line.split(',');
      if (row[sym]?.replace(/^"|"$/g,'') !== symbol || row[frame] !== tf || !/^\d+$/.test(row[vol])) continue;
      const t = Date.parse(row[time].replace(/\./g,'-').replace(' ','T')+'Z');
      if (Number.isFinite(t)) bars.set(t,+row[vol]);
    }
    return bars;
  });
}

async function samplesFor(symbol, tf, target, elapsed) {
  const start = target-lookback;
  const samples = new Map();
  // Read only relevant slots. Native H4 blocks cover broker session breaks
  // inside the day. Finer data can fill gaps only with complete intervals.
  const blocks = new Map();
  const sources = [...new Set([tf,'H4','H1','M15','M5','M1'])];
  for (const source of sources) {
    const step = frames[source];
    if (step>elapsed || (elapsed%step && source!=='H4')) continue;
    const files = (await listChunks(symbol,source)).filter(f=>f.end>=start && f.start<target);
    const bars = new Map();
    for (const file of files) {
      for (const [t,v] of await readChunk(file,symbol,source)) {
        const offset = ((t-target)%day+day)%day;
        if (t>=start && t<target && offset<elapsed*minute) bars.set(t,v);
      }
    }
    if (source==='H4' && tf==='D1') for (const [t,v] of bars) blocks.set(t,v);
    if (elapsed%step) continue;
    for (let t=target-day; t>=start; t-=day) {
      if (samples.has(t)) continue;
      let total=0;
      for (let offset=0;offset<elapsed;) {
        const at=t+offset*minute;
        if (offset%240===0 && offset+240<=elapsed && blocks.has(at)) {
          total+=blocks.get(at);
          offset+=240;
          continue;
        }
        const v=bars.get(at);
        if (v===undefined) { total=NaN; break; }
        total+=v;
        offset+=step;
      }
      if (Number.isFinite(total)) samples.set(t,total);
    }
    if (samples.size>=14) break;
  }
  return [...samples].sort((a,b)=>a[0]-b[0]).slice(-14).map(([t,v])=>({t,v}));
}

Deno.serve(async req => {
  if (req.method==='OPTIONS') return new Response(null,{status:204,headers:cors});
  const reply=(data,status=200)=>Response.json(data,{status,headers:{...cors,'Cache-Control':status===200?'public, max-age=120':'no-store'}});
  if (req.method!=='GET') return reply({},405);
  const q=new URL(req.url).searchParams;
  const symbol=q.get('symbol'), tf=q.get('tf'), target=Number(q.get('target')), elapsed=Number(q.get('elapsed'));
  if (!symbols.has(symbol) || !['M5','M15','M30','H1','H4','D1'].includes(tf) ||
      !Number.isSafeInteger(target) || target%(frames[tf]*minute)!==0 ||
      Math.abs(target-Date.now())>5*day || !Number.isInteger(elapsed) || elapsed<1 || elapsed>frames[tf]) return reply({},400);
  try { return reply({samples:await samplesFor(symbol,tf,target,elapsed)}); }
  catch { return reply({error:'Volume history unavailable'},503); }
});
