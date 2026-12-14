const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync(__dirname+'/../index.html','utf8');
const source=html.split('<script>')[1].split('</script>')[0];
new vm.Script(source);
const day=86400000, step=900000, base=Date.UTC(2026,11,11,18,15);
function desk(){
 const dom={}; const api=vm.runInNewContext(source.split('/* ---------- wiring ---------- */')[0]+
 'return {interaction,signals,rankOf,combineMoves,recentMoves,movementStats,store,ingest,buildModel,get:()=>model,alignmentHTML,feedStatus,renderCards,levelsHTML,roomOf,interactionHTML,volumeHTML,movementHTML,archiveSlots,volumeFor,chosenVolume,freshness,tickSamples,movementSlot,calendarCurrent,cfg,readCloud,refreshAll};})();',
 {Intl,Date,TextDecoder,Uint8Array,URLSearchParams,URL,localStorage:{getItem:()=>null},document:{getElementById:id=>dom[id]??={querySelector:()=>null}}});
 api.dom=dom;return api;
}
function bundle(now=base){
 let data='#FILE latest_rsi_summary.csv\nsymbol,timeframe,last_time,current_price,filename,server_utc_offset_min,exporter,export_utc,tick_time,market_session,end_hour\n';
 let series='';
 for(const [tf,delta] of Object.entries({D1:day,H4:16*step,H1:4*step,M15:step,M5:step/3})){
   const t=Math.floor(now/delta)*delta,name='NDX100_'+tf+'_RSI.csv';
   data+=['NDX100',tf,t,100,name,120,'1.42',now-7200000,now,'open',23].join(',')+'\n';
   series+='#FILE '+name+'\ntime,open,high,low,close,tick_volume,rsi_14,rsi_slope,atr_14,sma_89\n';
   for(let i=299;i>=0;i--)series+=[t-i*delta,98,101,96,100,150,55,1,6,95].join(',')+'\n';
 }
 let extra='#FILE session_moves.csv\nsymbol,slot_epoch,up_move,down_move\n';
 for(let i=1;i<=110;i++) extra+='NDX100,'+(now-i*day)/1000+',12,2\n';
 extra+='#FILE volume_slots.csv\nsymbol,slot_epoch,m5_ticks\n';
 for(let i=1;i<=22;i++) for(let j=0;j<=12;j++)extra+='NDX100,'+(now-day*i-step*j/3)/1000+',100\n';
 return data+series+extra;
}
test('new five-frame export parses, produces the summary, all panels and matched history',()=>{
 const api=desk(); assert.equal(api.ingest('x',bundle()),null);
 api.buildModel();const m=api.get()[0];
 assert.equal(m.views.length,5);assert.equal(api.store.endHour,23);
 assert.equal(api.store.version,'1.42');assert.equal(m.newest,base);
 assert.equal(api.store.exported,base-7200000);
 assert.equal(api.tickSamples(m,base-step,15).length,14);
 assert.equal(api.tickSamples(m,base-step,15)[0].v,300);
 assert.match(api.feedStatus(),/M5 included/);
 api.cfg.openSymbol=m.key;
 api.renderCards();assert.match(api.dom.cards.innerHTML,/Structure score/);
 assert.match(api.alignmentHTML(m),/Volume · M5/);assert.match(api.alignmentHTML(m),/Clear/);
 assert.match(api.levelsHTML(m),/Asian range/);assert.match(api.interactionHTML(m,api.roomOf(m)),/Prev day high/);
 assert.match(api.volumeHTML(m),/Higher than 13 of 14 sessions/);
 assert.match(api.movementHTML(m,true),/60 sessions/);
});
test('malformed or missing M5 never becomes a directional signal',()=>{
 const api=desk();api.ingest('x',bundle().replaceAll('M5','M10'));api.buildModel();
 const m=api.get()[0];assert.equal(api.signals(m)[3].name,'Missing');
 assert.match(api.feedStatus(),/M5 unavailable/);
});
test('weekend, in-session delay, broker closure, quote freshness and bad clocks are distinct',()=>{
 const api=desk(), views=[{tf:'M5',lastTime:base}];
 const state=(now,s={})=>api.freshness(views,s,now,0).state;
 assert.equal(state(base+2*day),'Weekend');assert.equal(state(base+9*60000),'Feed delayed');
 assert.equal(state(base-180000),'Clock mismatch');
 api.store.exported=base;
 assert.equal(state(base+30000,{session:'closed'}),'Market closed');
 assert.equal(state(base+30000,{tickTime:base}),'Current');
 assert.equal(state(base+30000,{tickTime:base-300000}),'Feed delayed');
 assert.equal(state(base+250000,{tickTime:base+250000}),'Feed delayed');
});
test('strict volume comparison excludes ties and is hidden when incomplete',()=>{
 const api=desk(),r={state:'ready',current:100,samples:Array.from({length:14},(_,i)=>({v:90+i}))};
 assert.equal(api.rankOf(r),'Higher than 10 of 14 sessions');r.samples.pop();assert.equal(api.rankOf(r),'');
});
test('gaps, duplicates, partial bars and future observations cannot add a historical session',()=>{
 const api=desk();const b=(i,j)=>({t:base-i*day+j*step,o:90,h:98,l:85,range:13});
 const moves=api.recentMoves([b(3,0),b(3,1),b(2,0),b(1,0),b(1,1),b(0,0)],base,base+2*step);
 assert.equal(moves.length,2);assert.equal(moves[0].up,8);assert.equal(moves[0].down,5);
 const merged=api.combineMoves(base,[moves[0],{...moves[1],t:base},{...moves[1],t:base+day},{...moves[1],t:base-step}],moves);
 assert.equal(merged.length,2);assert.equal(api.movementStats(merged,5),null);
});
test('both excursion directions can hit. Medians use the middle pair',()=>{
 const a=desk();const observations=Array.from({length:20},(_,i)=>({up:i,down:20}));
 const stats=a.movementStats(observations,10);
 assert.equal(stats[0].median,9.5);assert.equal(stats[0].percent,50);assert.equal(stats[1].percent,100);
});
test('consecutive touches, repeated visits, breaks and reclaims on both sides',()=>{
 const a=desk();const test={l:98,h:100,c:99},away={l:97,h:99,c:99},wick={l:99,h:101,c:99},cross={l:99,h:103,c:101};
 const f=bars=>a.interaction(bars,100,1).label;
 assert.equal(f([away]),'Untouched');assert.equal(f([test,test,away,test]),'Tested ×2');
 assert.equal(f([wick]),'Swept & reclaimed');assert.equal(f([cross]),'Broken');assert.equal(f([cross,wick]),'Reclaimed');
 assert.equal(a.interaction([cross],100,-1).label,'Swept & reclaimed');assert.equal(a.interaction([away],100,-1).label,'Broken');
 assert.equal(a.interaction([away],100,1,true).label,'Partial history');
});
test('a session opening beyond a previous level is distinct from a break during the day',()=>{
 const api=desk(),open={o:94,l:93,h:98,c:96,t:1},back={o:96,l:95,h:105,c:102,t:2};
 assert.equal(api.interaction([open],100,-1).label,'Opened below');
 assert.equal(api.interaction([open,back],100,-1).label,'Reclaimed');
 assert.equal(api.interaction([back,open],100,-1).label,'Broken');
});
test('M5 cannot be inferred from older feeds and an old calendar cannot confirm a quiet day',()=>{
 const api=desk();
 const sample='symbol,timeframe,last_time,current_price,filename,server_utc_offset_min\nSPX500,M15,2026.12.11 18:15,7100,SPX500_M15_RSI.csv,120';
 api.ingest('x',sample);api.buildModel();api.store.hasNews=true;api.store.newsComplete=false;
 assert.equal(api.calendarCurrent(),false);
 assert.equal(api.signals(api.get()[0])[3].name,'Missing');
 assert.equal(api.store.version,'');
});
test('4h and 1d tabs select the corresponding series in the panel and summary',()=>{
 const api=desk();api.ingest('x',bundle());api.buildModel();const m=api.get()[0];
 for(const [tf,label] of [['H4','4h'],['D1','1d']]){
   api.cfg.volumeTf[m.key]=tf;
   const panel=api.volumeHTML(m);
   assert.match(panel,new RegExp('data-volume-tf="'+tf+'"[^>]+aria-pressed="true"[^>]*>'+label+'</button>'));
   assert.equal(api.chosenVolume(m).tf,tf);
   assert.match(api.alignmentHTML(m),new RegExp('Volume · '+tf));
   if(tf==='D1') assert.match(panel,/full broker day/);
 }
});
test('an unversioned upload without M5 gets a specific uploader hint',()=>{
 const api=desk();api.ingest('x',bundle().replaceAll('M5','M10').replaceAll('1.42,',','));api.buildModel();
 assert.match(api.feedStatus(),/No M5 bars or exporter version/);
});
