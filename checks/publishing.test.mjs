import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync,d1Adapter} from '../scripts/local-db.mjs';
import {starterApp} from '../shared/app-model.mjs';
import {publicSnapshot} from '../shared/publishing.mjs';
import {handleApps} from '../worker/apps.mjs';
import {handlePublishing} from '../worker/publishing.mjs';
function setup(){const db=new DatabaseSync(':memory:');for(const n of readdirSync('drizzle').filter(x=>x.endsWith('.sql')).sort())db.exec(readFileSync('drizzle/'+n,'utf8'));return {db,env:{DB:d1Adapter(db)}};}
function req(path,method='GET',body,owner='alice'){return new Request('https://site.test'+path,{method,headers:{origin:'https://site.test','content-type':'application/json',...(owner?{'oai-authenticated-user-id':owner}:{})},...(body?{body:JSON.stringify(body)}:{})});}
test('publication excludes runtime inputs and private identity, starting state is opt-in',()=>{
 const app=starterApp();app.sharedState={configured:'start'};app.screens[0].state={configured:'screen'};app.runState={current:'summary',history:['welcome'],sharedState:{secret:'runtime'},screenStates:{welcome:{secret:'runtime-screen'}}};
 const clean=publicSnapshot(app,'public-id');assert.equal(clean.id,'public-id');assert.equal(clean.runState,undefined);assert.deepEqual(clean.sharedState,{});assert.deepEqual(clean.screens[0].state,{});assert.doesNotMatch(JSON.stringify(clean),/runtime-screen|runtime|configured/);
 const configured=publicSnapshot(app,'public-id',true);assert.deepEqual(configured.sharedState,{configured:'start'});assert.deepEqual(configured.screens[0].state,{configured:'screen'});assert.equal(configured.runState,undefined);assert.notEqual(app.id,clean.id);assert.ok(app.runState);
});
test('public app runs without a session, remains a snapshot, and owner can update or revoke it',async()=>{
 const {db,env}=setup(),app=starterApp(),privatePath='/api/apps/'+app.id,path=privatePath+'/publication';
 await handleApps(req(privatePath,'PUT',{app,baseRevision:0}),env);
 const result=await handlePublishing(req(path,'POST',{sourceRevision:1,basePublicationRevision:0,licenseId:'mit',grantConfirmed:true}),env);assert.equal(result.status,200);
 const {publication:p}=await result.json();assert.equal(p.revision,1);assert.notEqual(p.id,app.id);assert.equal(p.includeStartingData,false);
 const publicPath='/api/public/apps/'+p.id;const read=await handlePublishing(req(publicPath,'GET',null,null),env);assert.equal(read.status,200);const d=await read.json();assert.equal(d.app.screens.length,3);assert.equal(d.owner,undefined);assert.equal(d.appId,undefined);assert.equal(d.app.id,p.id);
 app.name='Private change';await handleApps(req(privatePath,'PUT',{app,baseRevision:1}),env);
 assert.notEqual((await (await handlePublishing(req(publicPath,'GET',null,null),env)).json()).app.name,app.name);
 assert.equal((await handlePublishing(req(path,'POST',{sourceRevision:1,basePublicationRevision:1}),env)).status,409);
 const updated=await (await handlePublishing(req(path,'POST',{sourceRevision:2,basePublicationRevision:1}),env)).json();assert.equal(updated.publication.id,p.id);assert.equal(updated.publication.revision,2);
 assert.equal((await (await handlePublishing(req(publicPath,'GET',null,null),env)).json()).app.name,'Private change');
 assert.equal((await handlePublishing(req(path,'DELETE',{basePublicationRevision:1}),env)).status,409);
 assert.equal((await handlePublishing(req(path,'DELETE',{basePublicationRevision:2}),env)).status,200);
 assert.equal((await handlePublishing(req(publicPath,'GET',null,null),env)).status,404);
 assert.equal((await handleApps(req(privatePath),env)).status,200);
 const again=await (await handlePublishing(req(path,'POST',{sourceRevision:2,basePublicationRevision:0,licenseId:'mit',grantConfirmed:true}),env)).json();assert.notEqual(again.publication.id,p.id);db.close();
});
test('publication management is owner-only, same-origin and revision checked',async()=>{
 const {db,env}=setup(),app=starterApp(),privatePath='/api/apps/'+app.id,path=privatePath+'/publication';await handleApps(req(privatePath,'PUT',{app,baseRevision:0}),env);
 const settings={sourceRevision:1,basePublicationRevision:0,licenseId:'mit',grantConfirmed:true};
 assert.equal((await handlePublishing(req(path,'GET',null,null),env)).status,401);
 assert.equal((await handlePublishing(req(path,'POST',settings,'bob'),env)).status,404);
 const foreign=req(path,'POST',settings);foreign.headers.set('origin','https://evil.test');assert.equal((await handlePublishing(foreign,env)).status,403);
 const one=await handlePublishing(req(path,'POST',settings),env);assert.equal(one.status,200);
 assert.equal((await handlePublishing(req(path,'POST',settings),env)).status,409);
 assert.equal((await handlePublishing(req(path,'DELETE',{basePublicationRevision:1},'bob'),env)).status,404);db.close();
});
test('broken apps and oversized publication settings never create public snapshots',async()=>{
 const {db,env}=setup(),app=starterApp(),privatePath='/api/apps/'+app.id,path=privatePath+'/publication';app.start='missing';await handleApps(req(privatePath,'PUT',{app,baseRevision:0}),env);
 assert.equal((await handlePublishing(req(path,'POST',{sourceRevision:1,basePublicationRevision:0,licenseId:'mit',grantConfirmed:true}),env)).status,400);
 assert.equal((await handlePublishing(req(path,'POST',{extra:'x'.repeat(2100)}),env)).status,413);
 assert.equal((await (await handlePublishing(req(path),env)).json()).publication,null);db.close();
});
