import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {runInNewContext} from 'node:vm';
import {DatabaseSync,d1Adapter} from '../scripts/local-db.mjs';
import {handleAi,MAX_BUILDS} from '../worker/ai.mjs';
import {guardJavaScript,validateArtifact} from '../shared/guard.mjs';
const artifact={title:'Test calculator',summary:'Adds two numbers.',html:'<label>A<input id="a"></label><output id="result"></output>',css:'body{color:#202627}',js:'document.querySelector("#result").textContent=2+2;',features:['Addition'],limitations:[]};
function setup(){const db=new DatabaseSync(':memory:');for(const name of readdirSync('drizzle').filter(x=>x.endsWith('.sql')).sort())db.exec(readFileSync('drizzle/'+name,'utf8'));return {db,env:{DB:d1Adapter(db),OPENAI_API_KEY:'test-provider-key'}};}
function req(path,method='GET',body,owner='owner-one'){return new Request('https://site.test'+path,{method,headers:{'content-type':'application/json',origin:'https://site.test',...(owner?{'oai-authenticated-user-id':owner}:{})},...(body?{body:JSON.stringify(body)}:{})});}
const done=()=>({id:'resp_fixture',status:'completed',usage:{input_tokens:1000,output_tokens:2000},output:[{content:[{type:'output_text',text:JSON.stringify(artifact)}]}]});

test('one persisted build submits once, resumes, and isolates owners',async()=>{
  const {db,env}=setup();let submissions=0;
  const provider=async(url,options={})=>{if(options.method==='POST'){submissions++;return Response.json({id:'resp_fixture',status:'queued'});}return Response.json(done());};
  const payload={id:randomUUID(),projectId:'project',prompt:'Build an addition calculator with two inputs'};
  const a=await (await handleAi(req('/api/builds','POST',payload),env,provider)).json();assert.equal(a.status,'queued');
  const b=await (await handleAi(req('/api/builds','POST',payload),env,provider)).json();assert.equal(b.id,a.id);assert.equal(submissions,1);
  const c=await (await handleAi(req('/api/builds/'+a.id),env,provider)).json();assert.equal(c.status,'completed');assert.equal(c.artifact.title,artifact.title);assert.equal(c.costUsd,.00975);
  await handleAi(req('/api/builds','POST',payload),env,provider);assert.equal(submissions,1);
  assert.equal((await handleAi(req('/api/builds/'+a.id,'GET',null,'other-owner'),env,provider)).status,404);
  assert.equal((await handleAi(req('/api/builds','POST',payload,'other-owner'),env,provider)).status,409);assert.equal(submissions,1);db.close();
});
test('auth, origin, and the daily cap reject before provider spending',async()=>{
  const {db,env}=setup();let calls=0;const provider=async()=>{calls++;return Response.json({id:'resp_fixture',status:'queued'});};
  assert.equal((await handleAi(req('/api/ai/status','GET',null,null),env,provider)).status,401);
  const payload={id:randomUUID(),projectId:'p',prompt:'Build a useful calculator'};
  const foreign=req('/api/builds','POST',payload);foreign.headers.set('origin','https://other.test');assert.equal((await handleAi(foreign,env,provider)).status,403);assert.equal(calls,0);
  for(let i=0;i<MAX_BUILDS;i++)db.prepare('INSERT INTO ai_builds(id,owner,project_id,status,payload,created_at,updated_at) VALUES(?,?,?, ?,?,?,?)').run(randomUUID(),'owner-one','p','completed','{"prompt":"Test"}',Date.now(),Date.now());
  assert.equal((await handleAi(req('/api/builds','POST',payload),env,provider)).status,429);assert.equal(calls,0);db.close();
});
test('provider failures are saved and same-request retries do not spend again',async()=>{
  const {db,env}=setup();let calls=0;const provider=async()=>{calls++;return Response.json({error:{code:'insufficient_quota'}},{status:429});};
  const payload={id:randomUUID(),projectId:'p',prompt:'Make a local budgeting calculator'};
  let result=await (await handleAi(req('/api/builds','POST',payload),env,provider)).json();assert.equal(result.status,'failed');assert.match(result.error,/balance/);
  result=await (await handleAi(req('/api/builds','POST',payload),env,provider)).json();assert.equal(result.status,'failed');assert.equal(calls,1);db.close();
});
test('cancel is idempotent and does not create a second provider response',async()=>{
  const {db,env}=setup();let creates=0,cancels=0;const provider=async(url)=>{if(url.endsWith('/cancel')){cancels++;return Response.json({id:'resp_fixture',status:'cancelled'});}creates++;return Response.json({id:'resp_fixture',status:'queued'});};
  const payload={id:randomUUID(),projectId:'p',prompt:'Make a local useful calculator'};
  await handleAi(req('/api/builds','POST',payload),env,provider);
  for(let i=0;i<2;i++){const data=await (await handleAi(req('/api/builds/'+payload.id+'/cancel','POST',{}),env,provider)).json();assert.equal(data.status,'cancelled');}
  assert.equal(creates,1);assert.equal(cancels,1);db.close();
});
test('shared beta budget counts other owners and uncertain requests before provider spending',async()=>{
  const {db,env}=setup();let calls=0;const provider=async()=>{calls++;return Response.json({id:'never-submitted',status:'queued'});};
  for(let i=0;i<10;i++)db.prepare('INSERT INTO ai_builds(id,owner,project_id,status,payload,created_at,updated_at) VALUES(?,?,?,?,?,?,?)').run(randomUUID(),'other-'+i,'p','uncertain','{"prompt":"Unknown provider response"}',Date.now(),Date.now());
  const status=await (await handleAi(req('/api/ai/status'),env,provider)).json();assert.equal(status.remaining,10);assert.equal(status.sharedQuotaAvailable,false);
  assert.equal((await handleAi(req('/api/builds','POST',{id:randomUUID(),projectId:'p',prompt:'Make a small browser calculator'}),env,provider)).status,429);assert.equal(calls,0);db.close();
});
test('loop instrumentation preserves normal loops and terminates a runaway loop',()=>{
  let work=0;const scope={__nodecraftLoopGuard(){if(++work>1000)throw Error('loop limit');}};
  assert.equal(runInNewContext(guardJavaScript('let n=0;for(let i=0;i<5;i++)n+=i;n'),scope),10);
  assert.throws(()=>runInNewContext(guardJavaScript('while(true){}'),scope,{timeout:500}),/loop limit/);
  work=0;assert.equal(runInNewContext(guardJavaScript('let n=0;for(let i=0;i<3;i++)for(let j=0;j<2;j++)n++;n'),{...scope}),6);
});
test('a dynamic DOM tool can have an empty HTML fragment and be recovered without resubmission',async()=>{
  assert.equal(validateArtifact({...artifact,html:'',js:'document.body.textContent="Ready";'}).html,'');
  assert.throws(()=>validateArtifact({...artifact,html:'',js:''}),/no interface/);
  const {db,env}=setup();const id=randomUUID();
  db.prepare('INSERT INTO ai_builds(id,owner,project_id,status,payload,provider_id,error,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)').run(id,'owner-one','p','failed','{"prompt":"Test"}','resp_fixture','Old validation error',Date.now(),Date.now());
  let creates=0,reads=0;const provider=async(url,options={})=>{if(options.method==='POST')creates++;else reads++;return Response.json(done());};
  const result=await (await handleAi(req('/api/builds/'+id+'/recheck','POST',{}),env,provider)).json();
  assert.equal(result.status,'completed');assert.equal(creates,0);assert.equal(reads,1);db.close();
});
