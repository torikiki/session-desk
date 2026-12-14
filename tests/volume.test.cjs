const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const html = fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const source = html.split('<script>')[1].split('/* ---------- wiring ---------- */')[0];
const api = vm.runInNewContext(source + '\nreturn {volumeComparison,volumeSeries,alignmentOf,ingest,store,buildModel,getModel:()=>model};})();', {
  Intl, Date, TextDecoder, Uint8Array, localStorage:{getItem:()=>null}, document:{getElementById:()=>null}
});
const day=86400000, minute=60000, today=Date.UTC(2026,11,10), slot=today+9*3600000+45*minute;
const priorDays=[];
for(let t=today-day;priorDays.length<14;t-=day) if(![0,6].includes(new Date(t).getUTCDay())) priorDays.push(t);
function fixture(){return {tf:'M15',volumeKind:'tick',bars:[...priorDays.map(t=>({t:t+9*3600000+45*minute,v:1000})),{t:slot,v:1800},{t:slot+15*minute,v:20}].sort((a,b)=>a.t-b.t)};}
const options={now:slot+18*minute};
test('14 prior trading sessions, same candle time, exclude forming candle',()=>{
  const result=api.volumeComparison(fixture(),null,options);
  assert.equal(result.state,'ready');assert.equal(result.current,1800);assert.equal(result.mean,1000);assert.equal(result.ratio,1.8);assert.equal(result.samples.length,14);assert.equal(result.target,slot);
});
test('today and other time slots never enter the baseline',()=>{
  const s=fixture();s.bars.push({t:slot-15*minute,v:999999},{t:priorDays[0]+8*3600000,v:999999});
  assert.equal(api.volumeComparison(s,null,options).mean,1000);
});
test('duplicate timestamps do not inflate sample count',()=>{
  const s=fixture();s.bars.push({...s.bars[0]});
  assert.equal(api.volumeComparison(s,null,options).samples.length,14);
});
test('short history is explicit and produces no ratio',()=>{
  const s=fixture();s.bars.shift();const r=api.volumeComparison(s,null,options);
  assert.equal(r.state,'history');assert.equal(r.samples.length,13);assert.equal(r.ratio,null);
});
test('zero current volume is valid, zero baseline is not divisible',()=>{
  const s=fixture();s.bars[s.bars.length-2].v=0;assert.equal(api.volumeComparison(s,null,options).ratio,0);
  s.bars.forEach(b=>b.v=0);assert.equal(api.volumeComparison(s,null,options).state,'zero');
});
test('missing and negative historical volumes are not zero-filled',()=>{
  const s=fixture();s.bars[0].v=NaN;s.bars[1].v=-1;const r=api.volumeComparison(s,null,options);
  assert.equal(r.samples.length,12);assert.equal(r.ratio,null);
});
test('stale final partial candle never becomes a completed volume sample',()=>{
  const s=fixture();const r=api.volumeComparison(s,null,{now:options.now+3*day});
  assert.equal(r.state,'stale');assert.equal(r.target,slot);assert.equal(r.ratio,null);
});
test('future bars report a clock mismatch',()=>{
  assert.equal(api.volumeComparison(fixture(),null,{now:slot}).state,'clock');
});
function intrabarFixture(){
  const s=fixture(), start=slot+15*minute;
  s.bars.push(...priorDays.map(t=>({t:t+10*3600000,v:5000})));
  const bars=[];
  for(const t of priorDays) for(let i=0;i<3;i++) bars.push({t:t+10*3600000+i*minute,v:50});
  for(let i=0;i<=3;i++) bars.push({t:start+i*minute,v:i===3?9999:100});
  return [s,{tf:'M1',volumeKind:'tick',bars}];
}
test('forming comparison uses equal completed minutes, never live partial minute',()=>{
  const [s,m]=intrabarFixture();const r=api.volumeComparison(s,m,options);
  assert.equal(r.mode,'forming');assert.equal(r.elapsed,3);assert.equal(r.current,300);assert.equal(r.mean,150);assert.equal(r.ratio,2);
});
test('a hole in M1 history falls back to the completed candle',()=>{
  const [s,m]=intrabarFixture();m.bars.shift();const r=api.volumeComparison(s,m,options);
  assert.equal(r.mode,'closed');assert.equal(r.ratio,1.8);
});
test('different volume types cannot be mixed',()=>{
  const [s,m]=intrabarFixture();m.volumeKind='real';assert.equal(api.volumeComparison(s,m,options).mode,'closed');
});
test('an explicitly confirmed closed tail can be used after its end',()=>{
  const s=fixture();s.bars.pop();const r=api.volumeComparison(s,null,{now:options.now,latestClosed:true});
  assert.equal(r.target,slot);assert.equal(r.current,1800);
});
test('unknown or missing volumes produce an honest empty state',()=>{
  assert.equal(api.volumeComparison(null,null,options).state,'missing');
  const s=fixture();s.bars[s.bars.length-2].v=NaN;assert.equal(api.volumeComparison(s,null,options).state,'missing-volume');
});
test('alignment cannot claim bullish alignment from missing or opposing timeframes',()=>{
  const m={price:100,views:[{tf:'H4',ma:{value:90},rsi:60}]};
  assert.equal(api.alignmentOf(m).bias,0);assert.equal(api.alignmentOf(m).missing,true);
  m.views.push({tf:'H1',ma:{value:90},rsi:60},{tf:'M15',ma:{value:90},rsi:55,slope:-1});
  assert.equal(api.alignmentOf(m).bias,1);assert.equal(api.alignmentOf(m).opposing,true);
  m.views[1].rsi=40;assert.equal(api.alignmentOf(m).bias,0);
});
test('ingestion preserves existing indicators and labels explicit tick volume correctly',()=>{
  api.ingest('TEST_M15_RSI.csv','time,open,high,low,close,tick_volume,volume,rsi_14,rsi_slope,atr_14,ema_89\n2026.12.10 09:45,99,102,98,100,123,999,55,-1,4,99');
  const s=api.store.series.get('TEST|M15');assert.equal(s.volumeKind,'tick');assert.equal(s.bars[0].v,123);assert.equal(s.bars[0].rsi,55);assert.equal(s.bars[0].atr,4);assert.equal(s.bars[0].ma.ema_89,99);
});

test('archive supplements short live history, with live priority at overlapping timestamps',()=>{
  const s=fixture(), removed=s.bars.splice(0,10);
  const archive=()=>({status:'ready',samples:[...removed,{...s.bars[0],v:99999},{t:slot,v:444},{t:slot-day+minute,v:444}]});
  const r=api.volumeComparison(s,null,{...options,archive});
  assert.equal(r.state,'ready');assert.equal(r.mean,1000);assert.equal(r.archiveCount,10);
});
test('archive fills matched elapsed minutes only when the current prefix is complete',()=>{
  const [s,m]=intrabarFixture();m.bars.shift();
  const archive=(t,elapsed)=>({status:'ready',samples:elapsed===3?[{t:priorDays[0]+10*3600000,v:150}]:[]});
  assert.equal(api.volumeComparison(s,m,{...options,archive}).ratio,2);
  m.bars=m.bars.filter(b=>b.t!==slot+16*minute);
  assert.equal(api.volumeComparison(s,m,{...options,archive}).mode,'closed');
});
test('M30 sums both M15 halves and skips gaps',()=>{
  const m={key:'ROLLUP'}, t=today;
  api.store.series.set('ROLLUP|M15',{tf:'M15',volumeKind:'tick',bars:[{t,v:2},{t:t+15*minute,v:3},{t:t+30*minute,v:100},{t:t+60*minute,v:1}]});
  const result=api.volumeSeries(m,'M30');
  assert.equal(result.bars[0].v,5);assert.equal(result.bars.length,2);
  assert.equal(result.bars[1].t,t+60*minute);assert.ok(Number.isNaN(result.bars[1].v));
});

test('4h matches the broker slot, skips a gap and excludes the forming five minutes',()=>{
  const start=today+12*60*minute, pastTicks=new Map();
  const bars=[...priorDays,today].flatMap(d=>[{t:d+480*minute,v:300},{t:d+720*minute,v:800}]);
  for(const d of priorDays) for(let j=0;j<20;j+=5) pastTicks.set(d+(720+j)*minute,10);
  const five={tf:'M5',volumeKind:'tick',bars:[0,5,10,15,20].map(j=>({t:start+j*minute,v:j===20?999:15}))};
  const ser={tf:'H4',volumeKind:'tick',bars},opts={now:start+22*minute,subSeries:[five],pastTicks};
  const r=api.volumeComparison(ser,null,opts);
  assert.equal(r.mode,'forming');assert.equal(r.elapsed,20);assert.equal(r.ratio,1.5);
  pastTicks.delete(priorDays[0]+720*minute);
  const closed=api.volumeComparison(ser,null,opts);
  assert.equal(closed.mode,'closed');assert.equal(closed.target,today+480*minute);assert.equal(closed.ratio,1);
});
test('1d uses whole H4 blocks plus the same completed minutes on prior broker days',()=>{
  const days=[...priorDays,today], pastTicks=new Map();
  const ser={tf:'D1',volumeKind:'tick',bars:days.map(t=>({t,v:999999}))};
  const blocks={tf:'H4',volumeKind:'tick',bars:days.flatMap(t=>[0,240,480].map(i=>({t:t+i*minute,v:i===480?999:t===today?200:100})))};
  for(const t of priorDays) pastTicks.set(t+480*minute,5);
  const five={tf:'M5',volumeKind:'tick',bars:[{t:today+480*minute,v:10},{t:today+485*minute,v:999}]};
  const opts={now:today+486*minute,subSeries:[five],pastTicks,blocks};
  const r=api.volumeComparison(ser,null,opts);
  assert.equal(r.elapsed,485);assert.equal(r.current,410);assert.equal(r.mean,205);assert.equal(r.ratio,2);
  five.bars.shift();pastTicks.set(today+480*minute,10);
  assert.equal(api.volumeComparison(ser,null,opts).mode,'closed');
});
test('1d closed ratios use only full prior broker days and preserve the 14-day minimum',()=>{
  const ser={tf:'D1',volumeKind:'tick',bars:[...priorDays.map(t=>({t,v:100})),{t:today,v:130},{t:today+day,v:999}]};
  const r=api.volumeComparison(ser,null,{now:today+day+minute});
  assert.equal(r.elapsed,1440);assert.equal(r.mode,'closed');assert.equal(r.ratio,1.3);
  ser.bars.shift();assert.equal(api.volumeComparison(ser,null,{now:today+day+minute}).ratio,null);
});
