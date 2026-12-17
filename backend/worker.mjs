const APP_ORIGIN = 'https://phoedsaucer.github.io';
const ROLES = ['daily','retro','metrics'];
const ROSTER = ['Данил','Арсений','Василиса','Леша Ш','Леша Б','Саша','Савва','Дима','Кирилл'];
const DURATIONS = [3,5,10,15,20,30,60];
const json = (body,status=200) => Response.json(body,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const fresh = () => Object.fromEntries(ROLES.map(r=>[r,{people:ROSTER.map((name,i)=>({id:String(i),name,parked:false})),winner:null,revision:0,pending:null}]));
function reveal(data,now) {
  if (!data.pending || data.pending.until>now) return false;
  const winner=data.people.find(p=>p.id===data.pending.winner);
  if(winner){ winner.parked=true; data.winner=winner.id; }
  data.pending=null;
  data.revision++;
  return true;
}
function publicView(state) {
  return Object.fromEntries(ROLES.map(r=>{
    const {pending,...data}=state[r];
    return [r,{...data,pending:pending?{until:pending.until}:null}];
  }));
}
function pick(n) {
  const b=new Uint32Array(1), limit=2**32-(2**32%n);
  do crypto.getRandomValues(b); while(b[0]>=limit);
  return b[0]%n;
}
function peopleFrom(input) {
  if(!Array.isArray(input)||input.length>50) return null;
  if(!input.every(p=>p && typeof p.id==='string' && /^[a-zA-Z0-9_-]{1,60}$/.test(p.id) &&
    typeof p.name==='string' && p.name.trim().length>0 && p.name.trim().length<=45 &&
    !/[\u0000-\u001f\u007f]/u.test(p.name) && typeof p.parked==='boolean')) return null;
  const items=input.map(p=>({id:p.id,name:p.name.trim(),parked:p.parked}));
  if(new Set(items.map(p=>p.id)).size!==items.length ||
     new Set(items.map(p=>p.name.toLocaleLowerCase('ru'))).size!==items.length) return null;
  return items;
}
async function same(a,b) {
  if(typeof b!=='string'||b.length<20||a.length>200) return false;
  const enc=new TextEncoder();
  const [lhs,rhs]=await Promise.all([a,b].map(x=>crypto.subtle.digest('SHA-256',enc.encode(x))));
  const A=new Uint8Array(lhs),B=new Uint8Array(rhs);
  let diff=0; for(let i=0;i<A.length;i++)diff|=A[i]^B[i]; return diff===0;
}
async function readJson(request) {
  const reader=request.body?.getReader();
  if(!reader) throw Error('empty');
  const decoder=new TextDecoder('utf-8',{fatal:true});
  let bytes=0, text='';
  for(;;) {
    const {done,value}=await reader.read();
    if(done)break;
    bytes+=value.byteLength;
    if(bytes>16000){await reader.cancel();throw Error('too large');}
    text+=decoder.decode(value,{stream:true});
  }
  return JSON.parse(text+decoder.decode());
}
export default {
  async fetch(request,env) {
    const u=new URL(request.url), origin=request.headers.get('Origin');
    if(u.pathname!=='/api/state') return json({error:'not-found'},404);
    if(origin && origin!==APP_ORIGIN) return json({error:'origin'},403);
    const cors={'Vary':'Origin','Access-Control-Allow-Origin':APP_ORIGIN,'Access-Control-Allow-Headers':'Content-Type, Authorization','Access-Control-Allow-Methods':'GET, POST, OPTIONS','Access-Control-Max-Age':'3600'};
    if(request.method==='OPTIONS')return new Response(null,{status:204,headers:cors});
    if(!['GET','POST'].includes(request.method))return json({error:'method'},405);
    let response, input;
    if(request.method==='POST' && origin===APP_ORIGIN){
      try{input=await readJson(request);}catch{response=json({error:'invalid'},400);}
    }
    const token=(request.headers.get('Authorization')??'').match(/^Bearer (.+)$/)?.[1]??'';
    const authorized=request.method==='GET'||(origin===APP_ORIGIN&&
      (input?.action==='spin'||await same(token,env.EDITOR_TOKEN)));
    if(!response){
      if(!authorized)response=json({error:'unauthorized'},401);
      else {
        try { response=await handle(request,env.DB,input); }
        catch {response=json({error:'unavailable'},503);}
      }
    }
    const headers=new Headers(response.headers);
    for(const [k,v] of Object.entries(cors))headers.set(k,v);
    return new Response(response.body,{status:response.status,headers});
  },
};
async function handle(request,db,input){
  if(request.method==='POST'){
    if(input?.action==='authorize')return json({authorized:true});
    if(!input||!ROLES.includes(input.role)||!Number.isSafeInteger(input.revision))return json({error:'invalid'},400);
  }
  const ddl='CREATE TABLE IF NOT EXISTS wheel (id INTEGER PRIMARY KEY CHECK(id=1), body TEXT NOT NULL)';
  for(let attempt=0;attempt<5;attempt++){
    let row;
    try{row=await db.prepare('SELECT body FROM wheel WHERE id=1').first();}
    catch(e){if(!String(e).includes('no such table'))throw e;await db.prepare(ddl).run();continue;}
    const state=row?JSON.parse(row.body):fresh();
    const now=Date.now(); let changed=false, status=200, error=null, draw=null;
    for(const r of ROLES) changed=reveal(state[r],now)||changed;
    if(input){
      const data=state[input.role];
      if(data.revision!==input.revision||data.pending){status=409;error='conflict';}
      else if(input.action==='spin'){
        const active=data.people.filter(p=>!p.parked);
        if(!active.length||!DURATIONS.includes(input.seconds)){status=400;error='invalid';}
        else {
          const index=pick(active.length);
          data.pending={winner:active[index].id,until:now+input.seconds*1000};
          data.revision++; changed=true;
          draw={index,until:data.pending.until,serverTime:now};
        }
      } else if(input.action==='reset'){
        data.people=data.people.map(p=>({...p,parked:false}));data.winner=null;
        data.revision++;changed=true;
      } else if(input.action==='edit'){
        const p=peopleFrom(input.people);
        if(!p){status=400;error='invalid';}
        else {data.people=p;if(!p.some(x=>x.parked&&x.id===data.winner))data.winner=null;data.revision++;changed=true;}
      } else {status=400;error='invalid';}
    }
    if(changed){
      const next=JSON.stringify(state);
      const result=row ?
        await db.prepare('UPDATE wheel SET body=? WHERE id=1 AND body=?').bind(next,row.body).run() :
        await db.prepare('INSERT OR IGNORE INTO wheel(id,body) VALUES(1,?)').bind(next).run();
      if(result.meta.changes!==1)continue;
    }
    return json({state:publicView(state),...(error?{error}:{}),...(draw?{draw}:{})},status);
  }
  return json({error:'unavailable'},503);
}
