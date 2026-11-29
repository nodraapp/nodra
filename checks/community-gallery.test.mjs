import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync,d1Adapter} from '../scripts/local-db.mjs';
import {starterApp} from '../shared/app-model.mjs';
import {remixApp} from '../shared/gallery-apps.mjs';
import {handleApps} from '../worker/apps.mjs';
import {handlePublishing} from '../worker/publishing.mjs';
function setup(){const db=new DatabaseSync(':memory:');for(const name of readdirSync('drizzle').filter(x=>x.endsWith('.sql')).sort())db.exec(readFileSync('drizzle/'+name,'utf8'));return {db,env:{DB:d1Adapter(db)}};}
const req=(path,method='GET',body,owner='alice')=>new Request('https://site.test'+path,{method,headers:{origin:'https://site.test','content-type':'application/json',...(owner?{'oai-authenticated-user-id':owner}:{})},...(body?{body:JSON.stringify(body)}:{})});
const settings={sourceRevision:1,basePublicationRevision:0,licenseId:'mit',grantConfirmed:true,listedInGallery:true,galleryDescription:'An editable budget app with three connected screens.',galleryCategory:'Robinhood Chain'};
async function saved(env,name='Alice budget',owner='alice'){const app=starterApp();app.name=name;await handleApps(req('/api/apps/'+app.id,'PUT',{app,baseRevision:0},owner),env);return app;}
async function feed(env,query=''){const response=await handlePublishing(req('/api/public/gallery'+query,'GET',null,null),env);return {status:response.status,...await response.json()};}
async function publish(env,app,body=settings,owner='alice'){const r=await handlePublishing(req('/api/apps/'+app.id+'/publication','POST',body,owner),env);assert.equal(r.status,200);return (await r.json()).publication;}
test('existing link publications remain unlisted until explicit gallery opt-in',async()=>{
 const {db,env}=setup(),app=await saved(env);let p=await publish(env,app,{sourceRevision:1,basePublicationRevision:0,licenseId:'mit',grantConfirmed:true});assert.equal(p.listedInGallery,false);assert.equal((await feed(env)).apps.length,0);
 p=await publish(env,app,{...settings,basePublicationRevision:1});assert.equal(p.listedInGallery,true);const list=await feed(env);assert.equal(list.apps.length,1);assert.equal(list.apps[0].id,p.id);assert.equal(list.apps[0].screens,3);assert.equal(list.apps[0].description,settings.galleryDescription);assert.equal(list.apps[0].payload,undefined);assert.equal(list.apps[0].owner,undefined);assert.equal(list.apps[0].appId,undefined);assert.ok(!JSON.stringify(list).includes(app.id));
 const foreign=req('/api/apps/'+app.id+'/publication','PATCH',{basePublicationRevision:p.revision,listedInGallery:false});foreign.headers.set('origin','https://other.test');assert.equal((await handlePublishing(foreign,env)).status,403);db.close();
});
test('another owner can run and save a remix while the original remains private and unchanged',async()=>{
 const {db,env}=setup(),app=await saved(env);app.runState={current:'summary',history:['welcome'],sharedState:{secret:'VISITOR_PRIVATE_INPUT'},screenStates:{}};await handleApps(req('/api/apps/'+app.id,'PUT',{app,baseRevision:1}),env);
 const p=await publish(env,app,{...settings,sourceRevision:2});const response=await handlePublishing(req('/api/public/apps/'+p.id,'GET',null,'bob'),env),publicData=await response.json();assert.equal(response.status,200);assert.ok(!JSON.stringify(publicData).includes('VISITOR_PRIVATE_INPUT'));
 assert.equal((await handleApps(req('/api/apps/'+app.id,'GET',null,'bob'),env)).status,404);assert.equal((await handlePublishing(req('/api/apps/'+app.id+'/publication','PATCH',{basePublicationRevision:1,listedInGallery:false},'bob'),env)).status,404);
 const copy=remixApp(publicData.app);copy.name='Bob independent app';copy.screens[0].artifact.html='<h1>My independent screen.</h1>';
 assert.equal((await handleApps(req('/api/apps/'+copy.id,'PUT',{app:copy,baseRevision:0},'bob'),env)).status,200);
 const original=await (await handleApps(req('/api/apps/'+app.id),env)).json(),bob=await (await handleApps(req('/api/apps/'+copy.id,'GET',null,'bob'),env)).json();assert.equal(original.app.name,'Alice budget');assert.equal(bob.app.name,'Bob independent app');assert.notEqual(copy.id,p.id);assert.notEqual(copy.id,app.id);
 assert.equal((await handlePublishing(req('/api/apps/'+app.id+'/publication','DELETE',{basePublicationRevision:1}),env)).status,200);assert.equal((await feed(env)).apps.length,0);assert.equal((await handlePublishing(req('/api/public/apps/'+p.id,'GET',null,null),env)).status,404);assert.equal((await handleApps(req('/api/apps/'+copy.id,'GET',null,'bob'),env)).status,200);db.close();
});
test('gallery metadata updates do not publish private draft changes; unlisting keeps the link',async()=>{
 const {db,env}=setup(),app=await saved(env),p=await publish(env,app);app.name='Unpublished private edit';await handleApps(req('/api/apps/'+app.id,'PUT',{app,baseRevision:1}),env);assert.equal((await feed(env)).apps[0].name,'Alice budget');
 const path='/api/apps/'+app.id+'/publication';const r=await handlePublishing(req(path,'PATCH',{basePublicationRevision:1,listedInGallery:false}),env);assert.equal(r.status,200);const unlisted=(await r.json()).publication;assert.equal(unlisted.sourceRevision,1);assert.equal((await feed(env)).apps.length,0);assert.equal((await (await handlePublishing(req('/api/public/apps/'+p.id,'GET',null,null),env)).json()).app.name,'Alice budget');
 assert.equal((await handlePublishing(req(path,'PATCH',{basePublicationRevision:1,listedInGallery:true}),env)).status,409);
 const updated=await publish(env,app,{...settings,sourceRevision:2,basePublicationRevision:unlisted.revision});assert.equal(updated.id,p.id);assert.equal((await feed(env)).apps[0].name,'Unpublished private edit');
 await handleApps(req('/api/apps/'+app.id+'/trash','POST',{baseRevision:2}),env);assert.equal((await feed(env)).apps.length,0);assert.equal((await handlePublishing(req('/api/public/apps/'+p.id,'GET',null,null),env)).status,404);db.close();
});
test('gallery validates listing metadata and filters and paginates without duplicates',async()=>{
 const {db,env}=setup();
 for(let i=0;i<4;i++){const app=await saved(env,i===0?'100% workshop':'Community app '+i);const p=await publish(env,app,{...settings,galleryCategory:i%2?'Data tools':'Everyday tools'});db.prepare('UPDATE public_apps SET gallery_listed_at=? WHERE id=?').run(1234567890000,p.id);}
 const one=await feed(env,'?limit=2'),two=await feed(env,'?limit=2&before='+encodeURIComponent(one.nextCursor));assert.equal(one.apps.length,2);assert.equal(two.apps.length,2);assert.equal(new Set([...one.apps,...two.apps].map(a=>a.id)).size,4);assert.equal(two.nextCursor,null);
 assert.equal((await feed(env,'?category=Data%20tools')).apps.length,2);assert.equal((await feed(env,'?q=WORKSHOP')).apps.length,1);assert.equal((await feed(env,'?q=%25')).apps.length,1);assert.equal((await feed(env,'?limit=25')).status,400);assert.equal((await feed(env,'?before=broken')).status,400);
 const app=await saved(env,'Invalid listing'),path='/api/apps/'+app.id+'/publication';assert.equal((await handlePublishing(req(path,'POST',{...settings,galleryDescription:'short'}),env)).status,400);assert.equal((await handlePublishing(req(path,'POST',{...settings,galleryCategory:'Other'}),env)).status,400);assert.equal((await handlePublishing(req(path,'POST',{...settings,galleryDescription:'x'.repeat(221)}),env)).status,400);assert.equal((await feed(env)).apps.length,4);db.close();
});

test('community totals count only listed active apps and distinct publishing accounts',async()=>{
 const {db,env}=setup();const a=await saved(env,'One'),b=await saved(env,'Two');await publish(env,a);const p=await publish(env,b);let data=await feed(env,'?q=nomatch');assert.deepEqual(data.stats,{communityApps:2,communityMakers:1});assert.equal(data.apps.length,0);
 await handlePublishing(req('/api/apps/'+b.id+'/publication','PATCH',{basePublicationRevision:p.revision,listedInGallery:false}),env);data=await feed(env);assert.deepEqual(data.stats,{communityApps:1,communityMakers:1});db.close();
});
