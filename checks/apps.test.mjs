import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {DatabaseSync,d1Adapter} from '../scripts/local-db.mjs';
import {starterApp,normalizeApp,inspectApp} from '../shared/app-model.mjs';
import {handleApps} from '../worker/apps.mjs';
import {projectTool} from '../client/graph-tool.mjs';
import {createTemplate} from '../client/engine.mjs';
function setup(){const db=new DatabaseSync(':memory:');for(const n of readdirSync('drizzle').filter(x=>x.endsWith('.sql')).sort())db.exec(readFileSync('drizzle/'+n,'utf8'));return {db,env:{DB:d1Adapter(db)}};}
function req(path,method='GET',body,owner='alice'){return new Request('https://site.test'+path,{method,headers:{origin:'https://site.test','content-type':'application/json',...(owner?{'oai-authenticated-user-id':owner}:{})},...(body?{body:JSON.stringify(body)}:{})});}
test('three-screen app validates, detects broken paths and invalid code',()=>{
 const a=starterApp();assert.deepEqual(inspectApp(a),{errors:[],warnings:[]});
 a.screens[0].links[0].target='missing';assert.match(inspectApp(a).errors.join(' '),/existing destination/);
 a.screens[0].links[0].target='budget';a.screens[1].artifact.js='const = ;';assert.match(inspectApp(a).errors.join(' '),/Budget planner/);
 const b=starterApp();b.start='missing';assert.match(inspectApp(b).errors.join(' '),/start screen/);
});
test('Workspace graph screens use the trusted RH adapter and remain editable',()=>{
 const tool=projectTool(createTemplate('network'));assert.match(tool.js,/window.nodra.readNetwork/);assert.doesNotMatch(tool.js,/fetch\(/);assert.match(tool.html,/Run again/);assert.equal(inspectApp({...starterApp(),screens:[{id:'network',name:'Network',artifact:tool,links:[],state:{}}],start:'network'}).errors.length,0);
});
test('project import keeps source/state but rejects duplicates and oversized data',()=>{
 const a=starterApp();a.runState={current:'summary',history:['welcome','budget'],sharedState:{eth:.6,runs:30},screenStates:{}};
 const b=normalizeApp(JSON.parse(JSON.stringify(a)));assert.equal(b.runState.sharedState.eth,.6);assert.equal(b.screens[1].links[0].showButton,false);
 a.screens.push(a.screens[0]);assert.throws(()=>normalizeApp(a),/unique/);
 const c=starterApp();c.sharedState={text:'x'.repeat(100001)};assert.throws(()=>normalizeApp(c),/100 KB/);
});
test('private saved app round-trip isolates owners and uses optimistic revision checks',async()=>{
 const {db,env}=setup(),app=starterApp(),path='/api/apps/'+app.id;
 assert.equal((await handleApps(req(path,'GET',null,null),env)).status,401);
 const first=await (await handleApps(req(path,'PUT',{app,baseRevision:0}),env)).json();assert.equal(first.revision,1);
 const recovered=await (await handleApps(req(path),env)).json();assert.equal(recovered.app.screens.length,3);assert.equal(recovered.app.name,app.name);
 assert.equal((await handleApps(req(path,'GET',null,'bob'),env)).status,404);
 assert.equal((await (await handleApps(req('/api/apps','GET',null,'bob'),env)).json()).apps.length,0);
 app.name='Updated';assert.equal((await (await handleApps(req(path,'PUT',{app,baseRevision:1}),env)).json()).revision,2);
 assert.equal((await handleApps(req(path,'PUT',{app,baseRevision:1}),env)).status,409);
 assert.equal((await (await handleApps(req(path),env)).json()).app.name,'Updated');db.close();
});
test('foreign-origin saves, mismatched IDs and oversized imports fail without changing saved data',async()=>{
 const {db,env}=setup(),app=starterApp(),path='/api/apps/'+app.id;
 const foreign=req(path,'PUT',{app,baseRevision:0});foreign.headers.set('origin','https://foreign.test');assert.equal((await handleApps(foreign,env)).status,403);
 assert.equal((await handleApps(req('/api/apps/'+randomUUID(),'PUT',{app,baseRevision:0}),env)).status,400);
 app.screens[0].artifact.html='x'.repeat(100001);assert.equal((await handleApps(req(path,'PUT',{app,baseRevision:0}),env)).status,400);
 assert.equal((await (await handleApps(req('/api/apps'),env)).json()).apps.length,0);db.close();
});
