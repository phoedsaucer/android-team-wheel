import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import worker from './worker.mjs';

const origin='https://phoedsaucer.github.io', token='test-token-long-enough-1234567';
function harness(){
 const db=new DatabaseSync(':memory:');
 const dbBinding={prepare(sql){
   const statement=db.prepare(sql);
   function query(values){return {first:async()=>statement.get(...values)||null,
    run:async()=>({meta:{changes:Number(statement.run(...values).changes)}})}}
   return {...query([]),bind:(...values)=>query(values)};
 }};
 const env={EDITOR_TOKEN:token,DB:dbBinding};
 return {call:(payload, key=token, requestOrigin=origin)=>worker.fetch(new Request('https://api.example/api/state',
   {method:payload?'POST':'GET',headers:{Origin:requestOrigin,...(payload?{Authorization:'Bearer '+key,'Content-Type':'application/json'}:{})},
   body:payload?JSON.stringify(payload):undefined}),env),db};
}
test('anyone can view or spin; edits and resets require the code',async()=>{
 const {call}=harness();
 const data=await (await call()).json();
 assert.equal(data.state.daily.people.length,9);
 assert.equal((await call({action:'authorize'},'bad')).status,401);
 assert.equal((await call({action:'authorize'},token,'https://other.example')).status,403);
 assert.equal((await call({action:'authorize'})).status,200);
 assert.equal((await call({action:'reset',role:'retro',revision:0},'')).status,401);
 assert.equal((await call({action:'edit',role:'retro',revision:0,people:[]},'')).status,401);
 assert.equal((await call({action:'spin',role:'retro',revision:0,seconds:3},'')).status,200);
});
test('simultaneous spins accept only one; both clients get same winner after reveal',async()=>{
 const {call,db}=harness();
 const body={action:'spin',role:'daily',revision:0,seconds:3};
 const responses=await Promise.all([call(body,''),call(body,'')]);
 assert.deepEqual(responses.map(r=>r.status).sort(),[200,409]);
 const accepted=await responses.find(r=>r.status===200).json();
 assert.equal(accepted.state.daily.winner,null);
 assert.equal(Object.keys(accepted.state.daily.pending).length,1);
 const observer=await (await call()).json();
 assert.equal(observer.draw,undefined);
 assert.ok(observer.state.daily.pending);
 assert.equal(observer.state.retro.pending,null);
 const record=JSON.parse(db.prepare('SELECT body FROM wheel').get().body);
 record.daily.pending.until=Date.now()-1;
 db.prepare('UPDATE wheel SET body=?').run(JSON.stringify(record));
 const [one,two]=await Promise.all([call().then(r=>r.json()),call().then(r=>r.json())]);
 assert.equal(one.state.daily.winner,two.state.daily.winner);
 assert.equal(one.state.daily.winner,one.state.daily.people[accepted.draw.index].id);
 assert.equal(one.state.daily.people.filter(p=>p.parked).length,1);
 assert.equal(one.state.daily.revision,2);
});
test('editing and reset are shared and guarded by per-role revision',async()=>{
 const {call}=harness();
 const people=[{id:'one',name:'Аня',parked:true},{id:'two',name:'Рома',parked:false}];
 assert.equal((await call({action:'edit',role:'metrics',revision:0,people})).status,200);
 assert.equal((await call({action:'reset',role:'metrics',revision:0})).status,409);
 assert.equal((await call({action:'reset',role:'metrics',revision:1})).status,200);
 const s=(await (await call()).json()).state;
 assert.deepEqual(s.metrics.people,people.map(p=>({...p,parked:false})));
 assert.equal(s.daily.people.length,9);
 assert.equal((await call({action:'edit',role:'retro',revision:0,people:[...people,{id:'three',name:'  аНя ',parked:false}]})).status,400);
});
