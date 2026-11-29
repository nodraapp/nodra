import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {DatabaseSync,d1Adapter} from '../scripts/local-db.mjs';
import {handleApps} from '../worker/apps.mjs';
import {handlePublishing} from '../worker/publishing.mjs';
import {handleAi} from '../worker/ai.mjs';
import {takeLimit} from '../server/limits.mjs';
import {starterApp} from '../shared/app-model.mjs';
function setup(){const db=new DatabaseSync(':memory:');for(const n of readdirSync('drizzle').filter(n=>n.endsWith('.sql')).sort())db.exec(readFileSync('drizzle/'+n,'utf8'));return {db,env:{DB:d1Adapter(db),OPENAI_API_KEY:'test-only'}};}
function req(path,method='GET',body,owner='alice'){return new Request('https://site.test'+path,{method,headers:{origin:'https://site.test','content-type':'application/json','oai-authenticated-user-id':owner},...(body?{body:JSON.stringify(body)}:{})});}
const good={title:'Counter',summary:'Working counter',html:'<button id="add">Add</button><output id="count">0</output>',css:'',js:'let count=0;document.querySelector("#add").onclick=()=>document.querySelector("#count").textContent=++count;'};
const completed=(artifact=good)=>Response.json({id:'response-test',status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify(artifact)}]}],usage:{input_tokens:100,output_tokens:100}});
test('archive frees active capacity, copies are independent and duplicate IDs are idempotent',async()=>{
 const {db,env}=setup(),apps=Array.from({length:21},starterApp);for(const app of apps.slice(0,20))assert.equal((await handleApps(req('/api/apps/'+app.id,'PUT',{app,baseRevision:0}),env)).status,200);
 assert.equal((await handleApps(req('/api/apps/'+apps[20].id,'PUT',{app:apps[20],baseRevision:0}),env)).status,429);
 const source='/api/apps/'+apps[0].id;assert.equal((await handleApps(req(source+'/archive','POST',{baseRevision:1}),env)).status,200);
 const copy=randomUUID();assert.equal((await handleApps(req('/api/apps/'+apps[1].id+'/duplicate','POST',{baseRevision:1,newId:copy}),env)).status,200);assert.equal((await handleApps(req('/api/apps/'+apps[1].id+'/duplicate','POST',{baseRevision:1,newId:copy}),env)).status,200);
 assert.equal((await handleApps(req(source+'/restore','POST',{baseRevision:2}),env)).status,429);db.close();
});
test('saved versions restore source, trash revokes links and restore cannot revive an old link',async()=>{
 const {db,env}=setup(),app=starterApp(),path='/api/apps/'+app.id;await handleApps(req(path,'PUT',{app,baseRevision:0}),env);app.name='Second version';await handleApps(req(path,'PUT',{app,baseRevision:1}),env);
 assert.equal((await handleApps(req(path+'/versions','GET',null,'bob'),env)).status,404);assert.equal((await handleApps(req(path+'/restore-version','POST',{baseRevision:2,version:1}),env)).status,200);assert.notEqual((await (await handleApps(req(path),env)).json()).app.name,app.name);
 const p=(await (await handlePublishing(req(path+'/publication','POST',{sourceRevision:3,basePublicationRevision:0,licenseId:'mit',grantConfirmed:true}),env)).json()).publication;await handleApps(req(path+'/trash','POST',{baseRevision:3}),env);assert.equal((await handlePublishing(req('/api/public/apps/'+p.id),env)).status,404);assert.equal((await handleApps(req(path),env)).status,404);await handleApps(req(path+'/restore','POST',{baseRevision:4}),env);assert.equal((await handleApps(req(path),env)).status,200);assert.equal((await handlePublishing(req('/api/public/apps/'+p.id),env)).status,404);db.close();
});
test('guest limit, account cooldown and one active job apply before provider spending',async()=>{
 const {db,env}=setup();Object.assign(env,{ABUSE_CONTROLS:true,CLIENT_KEY:'network-a',MAX_OWNER_BUILDS:2});let calls=0;const fetcher=async()=>{calls++;return completed();};
 const submit=id=>handleAi(req('/api/builds','POST',{id,projectId:'project',prompt:'Build a simple counter tool.'}),env,fetcher);
 const one=randomUUID();assert.equal((await submit(one)).status,202);assert.equal((await submit(randomUUID())).status,429);assert.equal((await submit(one)).status,200);assert.equal(calls,1);
 db.prepare('UPDATE ai_builds SET created_at=created_at-20000').run();assert.equal((await submit(randomUUID())).status,202);db.prepare('UPDATE ai_builds SET created_at=created_at-20000').run();assert.equal((await submit(randomUUID())).status,429);assert.equal(calls,2);db.close();
});
test('new guest sessions cannot bypass the network daily quota',async()=>{
 const {db,env}=setup();Object.assign(env,{ABUSE_CONTROLS:true,CLIENT_KEY:'same-network',MAX_OWNER_BUILDS:2});let calls=0;for(let n=0;n<11;n++){const r=await handleAi(req('/api/builds','POST',{id:randomUUID(),projectId:'project',prompt:'Build a simple counter tool.'},'guest-'+n),env,async()=>{calls++;return completed();});assert.equal(r.status,n<10?202:429);}assert.equal(calls,10);db.close();
});
test('failed generated source can be repaired once, owner isolation and same-request recovery remain intact',async()=>{
 const {db,env}=setup(),first=randomUUID(),repair=randomUUID(),broken={...good,js:'const count=0;count=1;'};let calls=0;
 const a=await handleAi(req('/api/builds','POST',{id:first,projectId:'project',prompt:'Build a simple counter tool.'}),env,async()=>{calls++;return completed(broken);});const d=await a.json();assert.equal(d.status,'failed');assert.equal(d.repairable,true);assert.equal(d.artifact,null);
 const payload={id:repair,projectId:'project',prompt:'Build a simple counter tool.',repair:true,repairOf:first,error:d.error};
 assert.equal((await handleAi(req('/api/builds','POST',payload,'bob'),env,async()=>{throw Error('Must not call provider');})).status,404);
 const fetcher=async(_url,options)=>{calls++;assert.match(JSON.parse(options.body).input,/count=1/);return completed();};const b=await (await handleAi(req('/api/builds','POST',payload),env,fetcher)).json();assert.equal(b.status,'completed');assert.equal(b.artifact.js,good.js);await handleAi(req('/api/builds','POST',payload),env,fetcher);assert.equal(calls,2);db.close();
});
test('atomic rate buckets reject excess calls and reset after expiry',async()=>{
 const {db,env}=setup();const results=await Promise.all(Array.from({length:20},()=>takeLimit(env.DB,'test-limit',5,60)));assert.equal(results.filter(r=>r.allowed).length,5);db.prepare('UPDATE request_limits SET reset_at=0').run();assert.equal((await takeLimit(env.DB,'test-limit',5,60)).allowed,true);db.close();
});
test('permanent deletion requires Trash, current revision, exact name and ownership, and removes versions',async()=>{
 const {db,env}=setup(),app=starterApp(),path='/api/apps/'+app.id;await handleApps(req(path,'PUT',{app,baseRevision:0}),env);
 assert.equal((await handleApps(req(path+'/delete','POST',{baseRevision:1,confirmName:app.name}),env)).status,409);
 await handleApps(req(path+'/trash','POST',{baseRevision:1}),env);
 assert.equal((await handleApps(req(path+'/delete','POST',{baseRevision:2,confirmName:app.name},'bob'),env)).status,404);
 assert.equal((await handleApps(req(path+'/delete','POST',{baseRevision:1,confirmName:app.name}),env)).status,409);
 assert.equal((await handleApps(req(path+'/delete','POST',{baseRevision:2,confirmName:'wrong name'}),env)).status,400);
 assert.equal((await handleApps(req(path+'/delete','POST',{baseRevision:2,confirmName:app.name}),env)).status,200);
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM app_versions WHERE app_id=?').get(app.id).n,0);
 assert.equal((await handleApps(req(path+'/restore','POST',{baseRevision:2}),env)).status,404);db.close();
});
