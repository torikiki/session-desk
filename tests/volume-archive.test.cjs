const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const js=fs.readFileSync(__dirname+'/../supabase/functions/volume-baseline/index.js','utf8');
const day=86400000, minute=60000, today=Math.floor(Date.now()/day)*day;
function archive(data){
 let serve;
 const Deno={env:{get:()=>''},serve:fn=>serve=fn};
 vm.runInNewContext(js+`
 listChunks=async (_,tf)=>data[tf]?[{start:0,end:Date.now()}]:[];
 readChunk=async (_,sym,tf)=>data[tf];`,{Deno,Date,URL,Response,data});
 return (tf,elapsed,target=today)=>serve(new Request('https://example.test/?symbol=EURUSD.i&tf='+tf+'&elapsed='+elapsed+'&target='+target));
}
test('archive returns native H4 and D1, and combines whole H4 blocks with shorter elapsed slots',async()=>{
 const data={H4:new Map(),D1:new Map(),M15:new Map()};
 for(let i=1;i<=16;i++){
   const t=today-i*day;
   data.H4.set(t,300);data.D1.set(t,1200);data.M15.set(t+240*minute,25);
 }
 const get=archive(data);
 for(const [tf,elapsed,v] of [['H4',240,300],['D1',1440,1200],['D1',255,325]]){
   const res=await get(tf,elapsed);assert.equal(res.status,200);
   const {samples}=await res.json();assert.equal(samples.length,14);
   assert.equal(samples[0].t,today-14*day);assert.ok(samples.every(x=>x.v===v));
 }
 assert.equal((await get('H4',241)).status,400);
 assert.equal((await get('D1',1440,today+minute)).status,400);
});
test('archive skips incomplete intervals without filling missing minutes with zero',async()=>{
 const t=today-day, data={M5:new Map([[t,10],[t+10*minute,5]])};
 const get=archive(data);
 assert.deepEqual((await (await get('H4',15)).json()).samples,[]);
 data.M5.set(t+5*minute,2);
 assert.deepEqual((await (await get('H4',15)).json()).samples,[{t,v:17}]);
 assert.deepEqual((await (await get('M5',5)).json()).samples,[{t,v:10}]);
});
