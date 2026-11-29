import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync,d1Adapter} from '../scripts/local-db.mjs';
import {starterApp,normalizeApp} from '../shared/app-model.mjs';
import {galleryApp,remixApp} from '../shared/gallery-apps.mjs';
import {appLicenses,publicationGrant,normalizeGrant} from '../shared/app-licenses.mjs';
import {compileApplication,standaloneApplication} from '../client/app-runtime.mjs';
import {handleApps} from '../worker/apps.mjs';
import {handlePublishing} from '../worker/publishing.mjs';
function setup(){const db=new DatabaseSync(':memory:');for(const n of readdirSync('drizzle').filter(n=>n.endsWith('.sql')).sort())db.exec(readFileSync('drizzle/'+n,'utf8'));return {db,env:{DB:d1Adapter(db)}};}
const req=(path,method='GET',data)=>new Request('https://site.test'+path,{method,headers:{origin:'https://site.test','content-type':'application/json','oai-authenticated-user-id':'alice'},...(data?{body:JSON.stringify(data)}:{})});
test('new publication needs a deliberate grant; published editions cannot change it',async()=>{
 const {db,env}=setup(),app=starterApp(),path='/api/apps/'+app.id;await handleApps(req(path,'PUT',{app,baseRevision:0}),env);
 const body={sourceRevision:1,basePublicationRevision:0};assert.equal((await handlePublishing(req(path+'/publication','POST',body),env)).status,400);
 assert.equal((await handlePublishing(req(path+'/publication','POST',{...body,licenseId:'__proto__',grantConfirmed:true}),env)).status,400);
 const response=await handlePublishing(req(path+'/publication','POST',{...body,licenseId:'nodra-commercial-remix',grantConfirmed:true}),env);assert.equal(response.status,200);const {publication}=await response.json();assert.equal(publication.license.id,'nodra-commercial-remix');
 const saved=await (await handlePublishing(req('/api/public/apps/'+publication.id),env)).json();assert.equal(saved.app.license.termsHash,'sha256:'+createHash('sha256').update(saved.app.license.termsText).digest('hex'));
 assert.equal((await handlePublishing(req(path+'/publication','POST',{...body,basePublicationRevision:1,licenseId:'mit',grantConfirmed:true}),env)).status,400);
 const updated=await (await handlePublishing(req(path+'/publication','POST',{...body,basePublicationRevision:1}),env)).json();assert.deepEqual(updated.publication.license,publication.license);db.close();
});
test('legacy publication updates do not add a new license retroactively',async()=>{
 const {db,env}=setup(),app=starterApp(),path='/api/apps/'+app.id;await handleApps(req(path,'PUT',{app,baseRevision:0}),env);
 const r=await (await handlePublishing(req(path+'/publication','POST',{sourceRevision:1,basePublicationRevision:0,licenseId:'mit',grantConfirmed:true}),env)).json();
 const payload=JSON.parse(db.prepare('SELECT payload FROM public_apps WHERE id=?').get(r.publication.id).payload);delete payload.license;db.prepare('UPDATE public_apps SET payload=? WHERE id=?').run(JSON.stringify(payload),r.publication.id);
 const update={sourceRevision:1,basePublicationRevision:1};assert.equal((await handlePublishing(req(path+'/publication','POST',{...update,licenseId:'mit',grantConfirmed:true}),env)).status,400);
 const next=await (await handlePublishing(req(path+'/publication','POST',update),env)).json();assert.equal(next.publication.license,null);assert.equal(JSON.parse(db.prepare('SELECT payload FROM public_apps WHERE id=?').get(r.publication.id).payload).license,undefined);db.close();
});
test('Remix, JSON normalization and standalone export retain upstream grants',()=>{
 const source=galleryApp('csv-expenses'),copy=remixApp(source);assert.equal(copy.license,undefined);assert.deepEqual(copy.attributions,[source.license]);assert.deepEqual(normalizeApp(JSON.parse(JSON.stringify(copy))).attributions,copy.attributions);
 const html=standaloneApplication({id:copy.id,name:copy.name,start:copy.start,screens:[],documents:{},initial:{},notices:copy.attributions});assert.ok(html.includes(source.license.termsHash));assert.match(html,/NODRA contributors/);assert.match(html,/permission notice shall be included/);
 assert.throws(()=>normalizeGrant({...source.license,termsHash:'sha256:'+'0'.repeat(64)}),/incomplete/);assert.throws(()=>normalizeGrant({...source.license,termsText:'Changed terms'}),/supported/);
});
test('canonical grants use known terms, not a supplied client text or author identity',async()=>{
 const grant=await publicationGrant({licenseId:'mit',grantConfirmed:true,termsText:'mine',licensor:{id:'fake'}},null,{id:'author-id',display_name:'Actual author'},'free',1000);assert.equal(grant.termsText,appLicenses.mit.termsText);assert.equal(grant.licensor.name,'Actual author');assert.equal(grant.grantedAt,1000);
 await assert.rejects(()=>publicationGrant({licenseId:'mit'},null,{id:'author-id',display_name:'Author'},'free'),/confirm/);
});
