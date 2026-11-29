import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync,d1Adapter} from '../scripts/local-db.mjs';
import {starterApp} from '../shared/app-model.mjs';
import {remixApp} from '../shared/gallery-apps.mjs';
import {handleProfiles,ensureAuthor,resolveAuthor} from '../worker/profiles.mjs';
import {handlePublishing} from '../worker/publishing.mjs';
import {handleApps} from '../worker/apps.mjs';
import {transferAuthorProfile} from '../server/profile-transfer.mjs';

function setup(){const db=new DatabaseSync(':memory:');for(const name of readdirSync('drizzle').filter(x=>x.endsWith('.sql')).sort())db.exec(readFileSync('drizzle/'+name,'utf8'));return {db,env:{DB:d1Adapter(db)}};}
const req=(path,method='GET',body,owner='alice-private-account')=>new Request('https://site.test'+path,{method,headers:{origin:'https://site.test','content-type':'application/json',...(owner?{'oai-authenticated-user-id':owner}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});
async function profile(env,displayName='Alice Studio',owner='alice-private-account',baseRevision=0){const r=await handleProfiles(req('/api/profile','PUT',{displayName,bio:'Small useful tools.',baseRevision},owner),env);assert.equal(r.status,200);return (await r.json()).profile;}
async function save(env,name,owner='alice-private-account',app=starterApp()){app.name=name;const r=await handleApps(req('/api/apps/'+app.id,'PUT',{app,baseRevision:0},owner),env);assert.equal(r.status,200);return app;}
async function publish(env,app,listed=true,owner='alice-private-account'){const r=await handlePublishing(req('/api/apps/'+app.id+'/publication','POST',{sourceRevision:1,basePublicationRevision:0,licenseId:'mit',grantConfirmed:true,listedInGallery:listed,galleryDescription:'Three connected screens for planning a useful budget.',galleryCategory:'Everyday tools'},owner),env);assert.equal(r.status,200);return (await r.json()).publication;}
async function publicAuthor(env,id){return (await (await handleProfiles(req('/api/public/authors/'+id,'GET',undefined,null),env)).json()).author;}
async function feed(env,id,extra=''){return (await (await handlePublishing(req('/api/public/gallery?author='+id+extra,'GET',undefined,null),env)).json()).apps;}

test('author settings require a session and same origin, validate input and reject stale writes',async()=>{
 const {db,env}=setup();
 assert.equal((await handleProfiles(req('/api/profile','GET',undefined,null),env)).status,401);
 assert.equal((await (await handleProfiles(req('/api/profile'),env)).json()).profile,null);
 const foreign=req('/api/profile','PUT',{displayName:'Alice',bio:'',baseRevision:0});foreign.headers.set('origin','https://other.test');assert.equal((await handleProfiles(foreign,env)).status,403);
 for(const data of [null,[],{displayName:'x',bio:'',baseRevision:0},{displayName:'Alice',bio:'x'.repeat(281),baseRevision:0}])assert.equal((await handleProfiles(req('/api/profile','PUT',data),env)).status,400);
 const p=await profile(env);assert.match(p.id,/^[a-f0-9-]{36}$/);assert.equal(p.revision,1);
 assert.equal((await handleProfiles(req('/api/profile','PUT',{displayName:'Lost edit',bio:'',baseRevision:0}),env)).status,409);
 assert.equal((await (await handleProfiles(req('/api/profile','GET',undefined,'bob-private-account'),env)).json()).profile,null);
 const bob=await profile(env,'Bob Studio','bob-private-account');assert.notEqual(p.id,bob.id);assert.equal((await publicAuthor(env,p.id)).name,'Alice Studio');db.close();
});

test('author pages and filters expose only gallery apps, with current public names and stable links',async()=>{
 const {db,env}=setup(),p=await profile(env),one=await save(env,'Visible one'),two=await save(env,'Visible two');
 await publish(env,one);await publish(env,two);await publish(env,await save(env,'Link only'),false);await save(env,'Private project');
 const other=await save(env,'Another maker','bob-private-account');await publish(env,other,true,'bob-private-account');
 const author=await publicAuthor(env,p.id),apps=await feed(env,p.id);assert.equal(author.appCount,2);assert.deepEqual(new Set(apps.map(a=>a.name)),new Set(['Visible one','Visible two']));
 assert.ok(!JSON.stringify({author,apps}).includes('alice-private-account'));assert.ok(!JSON.stringify({author,apps}).includes(one.id));assert.equal(author.email,undefined);
 const renamed=await profile(env,'New Studio','alice-private-account',1);assert.equal(renamed.url,p.url);assert.equal(renamed.id,p.id);
 assert.equal((await feed(env,p.id))[0].author.name,'New Studio');assert.equal((await publicAuthor(env,p.id)).name,'New Studio');
 const publicApp=await (await handlePublishing(req('/api/public/apps/'+apps[0].id,'GET',undefined,null),env)).json();assert.equal(publicApp.author.name,'New Studio');
 assert.equal((await feed(env,p.id,'&q=two')).length,1);
 assert.equal((await feed(env,p.id,'&category=Data%20tools')).length,0);db.close();
});

test('unlisting, revoking and Trash remove works from the author page, while remixes belong to their maker',async()=>{
 const {db,env}=setup(),alice=await profile(env),app=await save(env,'Alice work'),p=await publish(env,app),path='/api/apps/'+app.id+'/publication';
 const original=await (await handlePublishing(req('/api/public/apps/'+p.id,'GET',undefined,null),env)).json(),copy=await save(env,'Bob copy','bob-private-account',remixApp(original.app));
 const bob=await profile(env,'Bob Studio','bob-private-account');await publish(env,copy,true,'bob-private-account');assert.equal((await feed(env,bob.id))[0].author.id,bob.id);assert.equal((await feed(env,alice.id))[0].author.id,alice.id);
 assert.equal((await handlePublishing(req(path,'PATCH',{basePublicationRevision:1,listedInGallery:false}),env)).status,200);
 assert.equal((await publicAuthor(env,alice.id)).appCount,0);assert.equal((await feed(env,alice.id)).length,0);assert.equal((await handlePublishing(req('/api/public/apps/'+p.id,'GET',undefined,null),env)).status,200);
 assert.equal((await handlePublishing(req(path,'PATCH',{basePublicationRevision:2,listedInGallery:true}),env)).status,200);assert.equal((await publicAuthor(env,alice.id)).appCount,1);
 await handleApps(req('/api/apps/'+app.id+'/trash','POST',{baseRevision:1}),env);assert.equal((await publicAuthor(env,alice.id)).appCount,0);
 assert.equal((await handleApps(req('/api/apps/'+copy.id,'GET',undefined,'bob-private-account'),env)).status,200);
 const fresh=await save(env,'Revoked work'),published=await publish(env,fresh);assert.equal((await publicAuthor(env,alice.id)).appCount,1);
 await handlePublishing(req('/api/apps/'+fresh.id+'/publication','DELETE',{basePublicationRevision:1}),env);assert.equal((await publicAuthor(env,alice.id)).appCount,0);assert.equal((await handlePublishing(req('/api/public/apps/'+published.id,'GET',undefined,null),env)).status,404);db.close();
});

test('automatic public names never reuse account identity; NODRA starters have an independent author',async()=>{
 const {db,env}=setup(),p=await ensureAuthor(env.DB,'private@example.test');assert.match(p.display_name,/^Maker [a-f0-9]{6}$/);assert.ok(!JSON.stringify(await publicAuthor(env,p.id)).includes('private@example.test'));
 const nodra=await publicAuthor(env,'nodra');assert.equal(nodra.name,'NODRA');assert.equal(nodra.appCount,4);assert.deepEqual(await feed(env,'nodra'),[]);
 assert.equal((await handleProfiles(req('/api/public/authors/'+crypto.randomUUID(),'GET',undefined,null),env)).status,404);
 assert.equal((await handlePublishing(req('/api/public/gallery?author=invalid','GET',undefined,null),env)).status,400);db.close();
});

// Run the transfer SQL against the same schema; only PostgreSQL parameter syntax differs.
function sqlClient(db){return {async query(sql,args){const ordered=[];sql=sql.replace(/\$(\d+)/g,(_,n)=>{ordered.push(args[Number(n)-1]);return '?';});const statement=db.prepare(sql);if(/^SELECT /i.test(sql)){const rows=statement.all(...ordered);return {rows,rowCount:rows.length};}return {rows:[],rowCount:Number(statement.run(...ordered).changes)};}};}
test('guest-to-account transfers retain or alias stable author links without leaking the old account',async()=>{
 const {db,env}=setup(),guest=await profile(env,'Guest maker','guest-one'),client=sqlClient(db);
 await transferAuthorProfile(client,'guest-one','account-one');assert.equal((await resolveAuthor(env.DB,guest.id)).owner,'account-one');assert.equal((await publicAuthor(env,guest.id)).id,guest.id);
 const next=await profile(env,'Another guest','guest-two');await transferAuthorProfile(client,'guest-two','account-one');assert.equal((await publicAuthor(env,next.id)).id,guest.id);assert.equal((await publicAuthor(env,next.id)).name,'Guest maker');
 const final=await profile(env,'Final account','account-two');await transferAuthorProfile(client,'account-one','account-two');assert.equal((await publicAuthor(env,guest.id)).id,final.id);assert.equal((await publicAuthor(env,next.id)).id,final.id);assert.equal((await publicAuthor(env,next.id)).name,'Final account');
 assert.equal(db.prepare('SELECT COUNT(*) AS total FROM author_profiles').get().total,1);db.close();
});
