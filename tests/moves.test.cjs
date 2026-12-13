const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const src=fs.readFileSync(__dirname+'/../supabase/functions/session-moves/index.js','utf8');
const env={Deno:{env:{get:()=>''},serve:f=>env.handler=f},Response,Request,URL};
vm.runInNewContext(src,env);
const day=86400000, step=900000, target=Date.UTC(2026,11,14,22,30);
test('moves use the slot open, both extremes and exclude today, weekends, gaps and bars at cutoff',()=>{
 const rows=new Map();
 for(let i=0;i<6;i++) {
   let t=target-i*day;
   rows.set(t,{open:99,high:100,low:98});
   if(i!==4) rows.set(t+step,{open:100,high:103,low:96});
   rows.set(t+2*step,{open:100,high:1000,low:1});
 }
 const r=env.excursions(rows,target,target+step*2);
 assert.equal(r.length,2);assert.equal(r[0].t,target-3*day);assert.equal(r[0].up,4);assert.equal(r[0].down,3);
});
test('archive parser filters timeframes, symbols and corrupt bars and deduplicates overlaps',()=>{
 const map=new Map(),csv='symbol,timeframe,broker_time,open,high,low,close,tick_volume,real_volume,spread_points\r\n'+
 '"NDX100",M15,2026.12.11 22:30:00,98,100,97,99,100,0,1\r\n'+
 '"NDX100",M5,2026.12.11 22:45:00,98,100,97,99,100,0,1\r\n'+
 'XAUUSD,M15,2026.12.11 22:45:00,98,100,97,99,100,0,1\r\n'+
 'NDX100,M15,2026.12.11 22:45:00,98,100,99,99,100,0,1\r\n';
 for(let i=0;i<2;i++)env.parseBars(csv,'NDX100',target,map);
 assert.equal(map.size,1);assert.equal(map.get(target-3*day).open,98);
});
test('only allowlisted markets and whole M15 intervals can request history',async()=>{
 const url='https://example.com/?target='+target+'&end='+(target+step)+'&symbol=';
 assert.equal((await env.handler(new Request(url+'ABC'))).status,400);
 assert.equal((await env.handler(new Request(url+'NDX100',{method:'OPTIONS'}))).status,204);
 assert.equal((await env.handler(new Request(url+'NDX100',{method:'POST'}))).status,405);
});
