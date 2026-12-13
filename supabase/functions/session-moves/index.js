// Expose only matched, completed M15 excursions. Raw broker CSVs stay in Storage.
const root = Deno.env.get('SUPABASE_URL') + '/storage/v1';
const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const allowed = new Set(['EURUSD.i','XAUUSD','NDX100','SPX500','USOUSD']);
const cors = {'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, apikey','Access-Control-Allow-Methods':'GET, OPTIONS'};
const day=86400000, step=900000, cache=new Map();

async function history(symbol, date) {
  const prefix=symbol+'_M15_';
  const index=await fetch(root+'/object/list/session-desk',{
    method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},
    body:JSON.stringify({prefix:'history',search:prefix,limit:100,sortBy:{column:'name',order:'desc'}})
  });
  if(!index.ok) throw Error('Index unavailable');
  const files=(await index.json()).filter(({name})=>{
    if(!name.startsWith(prefix)) return false;
    const match=/^(\d+)-(\d+)\.csv$/.exec(name.slice(prefix.length));
    return match && +match[1]*1000<date && +match[2]*1000>=date-150*day;
  });
  const candles=new Map();
  for(const {name} of files.slice(0,6).reverse()){
    const response=await fetch(root+'/object/public/session-desk/history/'+encodeURIComponent(name));
    if(!response.ok) throw Error('CSV unavailable');
    parseBars(await response.text(),symbol,date,candles);
  }
  return candles;
}

function parseBars(csv,symbol,date,candles){
  const lines=csv.trim().split(/\r?\n/);
  const fields=lines.shift().replace(/^\uFEFF/,'').split(',');
  const ids=['symbol','timeframe','broker_time','open','high','low'].map(k=>fields.indexOf(k));
  if(ids.includes(-1)) throw Error('Unsupported history format');
  const [s,tf,time,o,h,l]=ids;
  for(const line of lines){
    const row=line.split(',');
    if(row[s]?.replace(/^"|"$/g,'')!==symbol || row[tf]!=='M15') continue;
    const t=Date.parse(row[time]?.replace(/\./g,'-').replace(' ','T')+'Z');
    if(!Number.isFinite(t) || t<date-150*day || t>=date || t%step) continue;
    const open=+row[o], high=+row[h], low=+row[l];
    if(low>0 && low<=open && open<=high && Number.isFinite(high)) candles.set(t,{open,high,low});
  }
}

function excursions(candles,target,end){
  const samples=[];
  for(let i=1;i<=150 && samples.length<60;i++){
    const t=target-i*day, first=candles.get(t);
    if(!first || [0,6].includes(new Date(t).getUTCDay())) continue;
    let high=first.open, low=first.open, complete=true;
    for(let b=t;b<end-i*day;b+=step){
      const bar=candles.get(b);
      if(!bar){ complete=false; break; }
      high=Math.max(high,bar.high);
      low=Math.min(low,bar.low);
    }
    if(complete) samples.push({t,up:+(high-first.open).toFixed(8),down:+(first.open-low).toFixed(8)});
  }
  return samples;
}

Deno.serve(async req=>{
  if(req.method==='OPTIONS') return new Response(null,{status:204,headers:cors});
  const reply=(body,status=200)=>Response.json(body,{status,headers:{...cors,'Cache-Control':status===200?'public, max-age=900':'no-store'}});
  if(req.method!=='GET') return reply({},405);
  const q=new URL(req.url).searchParams;
  const symbol=q.get('symbol'),target=Number(q.get('target')),end=Number(q.get('end'));
  const date=Math.floor(target/day)*day;
  if(!allowed.has(symbol) || !Number.isSafeInteger(target) || !Number.isSafeInteger(end) ||
     target%step || end%step || end<=target || end>date+day || Math.abs(target-Date.now())>8*day) return reply({},400);
  const id=symbol+'|'+date;
  let entry=cache.get(id);
  try {
    if(!entry || entry.until<Date.now()){
      if(cache.size>=6) cache.delete(cache.keys().next().value);
      entry={until:Date.now()+900000,promise:history(symbol,date)};
      cache.set(id,entry);
    }
    return reply({samples:excursions(await entry.promise,target,end)});
  } catch {
    if(cache.get(id)===entry) cache.delete(id);
    return reply({error:'Session history unavailable'},503);
  }
});
