import {carryGrant} from '../shared/app-licenses.mjs';
import {normalizeApp} from '../shared/app-model.mjs';
const json=(data,status=200)=>Response.json(data,{status,headers:{'cache-control':'no-store'}});
const summary=r=>({id:r.id,name:r.name,revision:r.revision,updatedAt:r.updated_at,archivedAt:r.archived_at,deletedAt:r.deleted_at});
async function version(db,owner,row){await db.prepare('INSERT OR IGNORE INTO app_versions(owner,app_id,revision,payload,saved_at) VALUES(?,?,?,?,?)').bind(owner,row.id,row.revision,row.payload,row.updated_at).run();await db.prepare('DELETE FROM app_versions WHERE owner=? AND app_id=? AND revision<?').bind(owner,row.id,row.revision-9).run();}
async function capacity(db,owner){const n=await db.prepare('SELECT COUNT(*) AS total,COALESCE(SUM(CASE WHEN archived_at IS NULL AND deleted_at IS NULL THEN 1 ELSE 0 END),0) AS active FROM app_projects WHERE owner=?').bind(owner).first();return {total:Number(n.total),active:Number(n.active)};}
export async function handleApps(request,env){
 const url=new URL(request.url),owner=request.headers.get('oai-authenticated-user-id'),db=env.DB;
 if(!owner)return json({error:'Sign in to save or open private apps.'},401);
 if(!db)return json({error:'Private app storage is not available.'},503);
 if(!['GET','PUT','POST'].includes(request.method))return json({error:'Method not allowed.'},405);
 if(request.method!=='GET'){
  if(request.headers.get('origin')&&request.headers.get('origin')!==url.origin)return json({error:'Manage apps from NODRA.'},403);
  if(!request.headers.get('content-type')?.startsWith('application/json'))return json({error:'Send an app project as JSON.'},415);
 }
 try{
  if(url.pathname==='/api/apps'&&request.method==='GET'){
   const view=url.searchParams.get('view')||'active',where=view==='archived'?'archived_at IS NOT NULL AND deleted_at IS NULL':view==='trash'?'deleted_at IS NOT NULL':'archived_at IS NULL AND deleted_at IS NULL';
   const data=await db.prepare('SELECT id,name,revision,updated_at,archived_at,deleted_at FROM app_projects WHERE owner=? AND '+where+' ORDER BY updated_at DESC LIMIT 100').bind(owner).all();
   return json({apps:data.results.map(summary),capacity:await capacity(db,owner)});
  }
  const match=url.pathname.match(/^\/api\/apps\/([a-f0-9-]{36})(?:\/(archive|trash|restore|delete|duplicate|versions|restore-version))?$/);if(!match)return json({error:'App not found.'},404);
  const id=match[1],action=match[2],row=await db.prepare('SELECT * FROM app_projects WHERE owner=? AND id=?').bind(owner,id).first();
  if(request.method==='GET'){
   if(!row)return json({error:'This private app was not found in your account.'},404);
   if(action==='versions'){const data=await db.prepare('SELECT revision,saved_at FROM app_versions WHERE owner=? AND app_id=? ORDER BY revision DESC LIMIT 10').bind(owner,id).all();return json({versions:data.results.map(r=>({revision:r.revision,savedAt:r.saved_at})),currentRevision:row.revision});}
   if(action||row.deleted_at)return json({error:'This app is in Trash. Restore it from Manage apps.'},404);
   return json({app:JSON.parse(row.payload),revision:row.revision,updatedAt:row.updated_at,archivedAt:row.archived_at});
  }
  const limit=request.method==='PUT'?1250000:2048;if(Number(request.headers.get('content-length'))>limit)return json({error:'The request is too large.'},413);
  const raw=await request.text();if(raw.length>limit)return json({error:'The request is too large.'},413);let data;
  try{data=JSON.parse(raw);}catch{return json({error:'Invalid JSON.'},400);}
  const base=Number(data.baseRevision)||0,now=Date.now();
  if(row&&base!==row.revision)return json({error:'A newer saved version exists. Load it before making this change.',revision:row.revision},409);
  if(request.method==='POST'){
   if(!row||!action)return json({error:'Saved app not found.'},404);
   const cap=await capacity(db,owner);
   if(action==='delete'){
    if(!row.deleted_at)return json({error:'Move the app to Trash before deleting it permanently.'},409);
    if(data.confirmName!==row.name)return json({error:'Type the exact app name to confirm permanent deletion.'},400);
    const removed=await db.prepare('DELETE FROM app_projects WHERE owner=? AND id=? AND revision=? AND deleted_at IS NOT NULL').bind(owner,id,base).run();if(!removed.meta.changes)return json({error:'The app changed. Refresh Trash before deleting it.'},409);
    for(const table of ['public_apps','app_versions'])await db.prepare('DELETE FROM '+table+' WHERE owner=? AND app_id=?').bind(owner,id).run();return json({id,deleted:true});
   }
   if(action==='duplicate'){
    if(row.deleted_at)return json({error:'Restore the app before duplicating it.'},409);
    if(!/^[a-f0-9-]{36}$/.test(data.newId||'')||data.newId===id)return json({error:'Choose a new copy ID.'},400);
    const existing=await db.prepare('SELECT * FROM app_projects WHERE owner=? AND id=?').bind(owner,data.newId).first();if(existing)return json(summary(existing));
    if(cap.active>=20||cap.total>=100)return json({error:'Archive an active app first. Your account holds 20 active and 100 total apps.'},429);
    const app=carryGrant(normalizeApp(JSON.parse(row.payload)));app.id=data.newId;app.name=(app.name+' copy').slice(0,80);delete app.runState;app.updatedAt=now;
    const copy={id:app.id,name:app.name,payload:JSON.stringify(app),revision:1,updated_at:now};
    const result=await db.prepare('INSERT OR IGNORE INTO app_projects(owner,id,name,payload,revision,updated_at) SELECT ?,?,?,?,1,? WHERE (SELECT COUNT(*) FROM app_projects WHERE owner=? AND archived_at IS NULL AND deleted_at IS NULL)<20 AND (SELECT COUNT(*) FROM app_projects WHERE owner=?)<100').bind(owner,app.id,app.name,copy.payload,now,owner,owner).run();if(!result.meta.changes)return json({error:'The copy changed in another tab. Refresh Manage apps.'},409);
    await version(db,owner,copy);return json(summary(copy));
   }
   if(action==='restore-version'){
    if(row.deleted_at||row.archived_at)return json({error:'Restore the app to Active before restoring a version.'},409);
    const prior=await db.prepare('SELECT payload FROM app_versions WHERE owner=? AND app_id=? AND revision=?').bind(owner,id,Number(data.version)).first();if(!prior)return json({error:'That saved version is no longer available.'},404);
    const app=normalizeApp(JSON.parse(prior.payload));delete app.runState;app.updatedAt=now;await version(db,owner,row);
    const result=await db.prepare('UPDATE app_projects SET name=?,payload=?,revision=revision+1,updated_at=? WHERE owner=? AND id=? AND revision=?').bind(app.name,JSON.stringify(app),now,owner,id,base).run();if(!result.meta.changes)return json({error:'The app changed in another tab.'},409);
    await version(db,owner,{id,revision:base+1,payload:JSON.stringify(app),updated_at:now});return json({id,revision:base+1});
   }
   if(!['archive','trash','restore'].includes(action))return json({error:'Unsupported app action.'},405);
   if(action==='restore'&&cap.active>=20)return json({error:'Archive another active app before restoring this one.'},429);
   if(action==='restore'&&row.deleted_at)await db.prepare('DELETE FROM public_apps WHERE owner=? AND app_id=?').bind(owner,id).run();
   const result=await db.prepare('UPDATE app_projects SET archived_at=?,deleted_at=?,revision=revision+1,updated_at=? WHERE owner=? AND id=? AND revision=? AND (?=0 OR (SELECT COUNT(*) FROM app_projects WHERE owner=? AND archived_at IS NULL AND deleted_at IS NULL)<20)').bind(action==='archive'?now:null,action==='trash'?now:null,now,owner,id,base,action==='restore'?1:0,owner).run();if(!result.meta.changes)return json({error:'The app changed in another tab.'},409);
   if(action==='trash')await db.prepare('DELETE FROM public_apps WHERE owner=? AND app_id=?').bind(owner,id).run();
   return json({id,revision:base+1,archivedAt:action==='archive'?now:null,deletedAt:action==='trash'?now:null});
  }
  if(action)return json({error:'Unsupported app action.'},405);
  if(row&&(row.deleted_at||row.archived_at))return json({error:'Restore this app to Active before saving changes.'},409);
  let app;try{app=normalizeApp(data.app);}catch(e){return json({error:e.message},400);}if(app.id!==id)return json({error:'App ID does not match its saved location.'},400);
  if(!row){if(base!==0)return json({error:'This app has no saved version yet. Import it as a new app.'},409);const cap=await capacity(db,owner);if(cap.active>=20||cap.total>=100)return json({error:'Archive an active app first. Your account holds 20 active and 100 total apps.'},429);}
  if(row)await version(db,owner,row);
  const payload=JSON.stringify(app),saved=row?await db.prepare('UPDATE app_projects SET name=?,payload=?,revision=revision+1,updated_at=? WHERE owner=? AND id=? AND revision=?').bind(app.name,payload,now,owner,id,base).run():await db.prepare('INSERT OR IGNORE INTO app_projects(owner,id,name,payload,revision,updated_at) SELECT ?,?,?,?,1,? WHERE (SELECT COUNT(*) FROM app_projects WHERE owner=? AND archived_at IS NULL AND deleted_at IS NULL)<20 AND (SELECT COUNT(*) FROM app_projects WHERE owner=?)<100').bind(owner,id,app.name,payload,now,owner,owner).run();
  if(!saved.meta.changes)return json({error:'The saved app changed in another tab. Reload it before retrying.'},409);
  await version(db,owner,{id,revision:base+1,payload,updated_at:now});return json({id,revision:base+1,updatedAt:now});
 }catch{return json({error:'Private app storage is unavailable. Your browser draft is unchanged; export JSON as a backup.'},503);}
}
