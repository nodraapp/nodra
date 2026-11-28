import {publicSnapshot} from '../shared/publishing.mjs';
const json=(data,status=200)=>Response.json(data,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
const info=row=>({id:row.id,revision:row.revision,sourceRevision:row.source_revision,includeStartingData:!!row.include_starting_data,publishedAt:row.published_at,updatedAt:row.updated_at,url:'/share?id='+row.id});
export async function handlePublishing(request,env){
 const url=new URL(request.url),publicMatch=url.pathname.match(/^\/api\/public\/apps\/([a-f0-9-]{36})$/),privateMatch=url.pathname.match(/^\/api\/apps\/([a-f0-9-]{36})\/publication$/);
 if(!publicMatch&&!privateMatch)return json({error:'Published app not found.'},404);
 if(publicMatch&&request.method!=='GET')return json({error:'Method not allowed.'},405);
 const owner=request.headers.get('oai-authenticated-user-id');
 if(privateMatch&&!owner)return json({error:'Open your workspace to manage its publications.'},401);
 if(!env.DB)return json({error:'App storage is temporarily unavailable.'},503);
 try{
  if(publicMatch){
   const row=await env.DB.prepare('SELECT p.id,p.payload,p.revision,p.published_at,p.updated_at FROM public_apps p JOIN app_projects a ON a.id=p.app_id AND a.owner=p.owner WHERE p.id=? AND a.deleted_at IS NULL').bind(publicMatch[1]).first();
   return row?json({app:JSON.parse(row.payload),revision:row.revision,publishedAt:row.published_at,updatedAt:row.updated_at}):json({error:'This link is unavailable. Its owner may have unpublished the app.'},404);
  }
  if(!['GET','POST','DELETE'].includes(request.method))return json({error:'Method not allowed.'},405);
  const appId=privateMatch[1];
  const source=await env.DB.prepare('SELECT payload,revision,deleted_at FROM app_projects WHERE owner=? AND id=?').bind(owner,appId).first();
  if(!source||source.deleted_at)return json({error:'Save an active app in your workspace first.'},404);
  const row=await env.DB.prepare('SELECT * FROM public_apps WHERE owner=? AND app_id=?').bind(owner,appId).first();
  if(request.method==='GET')return json({publication:row?info(row):null});
  if(request.headers.get('origin')&&request.headers.get('origin')!==url.origin)return json({error:'Manage publication from NODRA.'},403);
  if(!request.headers.get('content-type')?.startsWith('application/json'))return json({error:'Send publication settings as JSON.'},415);
  if(Number(request.headers.get('content-length'))>2048)return json({error:'Publication settings are too large.'},413);
  const raw=await request.text();if(raw.length>2048)return json({error:'Publication settings are too large.'},413);
  let data;try{data=JSON.parse(raw);}catch{return json({error:'Invalid publication settings.'},400);}
  if(Number(data.basePublicationRevision)!==(row?.revision||0))return json({error:'Publication changed in another tab. Close this dialog and open it again.'},409);
  if(request.method==='DELETE'){
   if(row){const removed=await env.DB.prepare('DELETE FROM public_apps WHERE owner=? AND app_id=? AND revision=?').bind(owner,appId,row.revision).run();if(!removed.meta.changes)return json({error:'Publication changed. Refresh before unpublishing.'},409);}
   return json({publication:null});
  }
  if(Number(data.sourceRevision)!==source.revision)return json({error:'The saved app changed. Reload its latest version before publishing.'},409);
  const id=row?.id||crypto.randomUUID(),include=data.includeStartingData===true;let app;
  try{app=publicSnapshot(JSON.parse(source.payload),id,include);}catch(e){return json({error:e.message},400);}
  const now=Date.now(),payload=JSON.stringify(app);
  const saved=row?await env.DB.prepare('UPDATE public_apps SET name=?,payload=?,revision=revision+1,source_revision=?,include_starting_data=?,updated_at=? WHERE owner=? AND app_id=? AND revision=?').bind(app.name,payload,source.revision,include?1:0,now,owner,appId,row.revision).run():await env.DB.prepare('INSERT OR IGNORE INTO public_apps(id,owner,app_id,name,payload,revision,source_revision,include_starting_data,published_at,updated_at) VALUES(?,?,?,?,?,1,?,?,?,?)').bind(id,owner,appId,app.name,payload,source.revision,include?1:0,now,now).run();
  if(!saved.meta.changes)return json({error:'Publication changed in another tab. Close this dialog and open it again.'},409);
  return json({publication:info({id,revision:(row?.revision||0)+1,source_revision:source.revision,include_starting_data:include?1:0,published_at:row?.published_at||now,updated_at:now})});
 }catch{return json({error:'Publication storage is unavailable. Your private app is unchanged.'},503);}
}
