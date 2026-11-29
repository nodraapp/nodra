import {publicSnapshot,gallerySettings} from '../shared/publishing.mjs';
import {galleryCategories} from '../shared/gallery-catalog.mjs';
import {joinedAuthor} from '../shared/authors.mjs';
import {ensureAuthor,resolveAuthor} from './profiles.mjs';
const json=(data,status=200)=>Response.json(data,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
const info=row=>({id:row.id,revision:row.revision,sourceRevision:row.source_revision,includeStartingData:!!row.include_starting_data,publishedAt:row.published_at,updatedAt:row.updated_at,url:'/share?id='+row.id,listedInGallery:!!row.gallery_listed_at,galleryDescription:row.gallery_description||'',galleryCategory:row.gallery_category||'Everyday tools'});
async function publicGallery(url,db){
 const q=(url.searchParams.get('q')||'').trim().slice(0,80).toLowerCase(),category=url.searchParams.get('category')||'All',rawLimit=url.searchParams.get('limit'),limit=rawLimit===null?12:Number(rawLimit),cursor=url.searchParams.get('before');
 if(!Number.isInteger(limit)||limit<1||limit>24||!['All',...galleryCategories].includes(category))return json({error:'Choose an available category and a page size from 1 to 24.'},400);
 const where=['p.gallery_listed_at IS NOT NULL','a.deleted_at IS NULL'],args=[];
 const authorId=url.searchParams.get('author');
 if(authorId==='nodra')return json({apps:[],nextCursor:null});
 if(authorId){if(!/^[a-f0-9-]{36}$/.test(authorId))return json({error:'Choose a valid author profile.'},400);const author=await resolveAuthor(db,authorId);if(!author)return json({error:'This author profile could not be found.'},404);where.push('p.owner=?');args.push(author.owner);}
 if(category!=='All'){where.push('p.gallery_category=?');args.push(category);}
 if(q){where.push("(LOWER(p.name) LIKE ? ESCAPE '!' OR LOWER(p.gallery_description) LIKE ? ESCAPE '!')");const value='%'+q.replace(/[!%_]/g,c=>'!'+c)+'%';args.push(value,value);}
 if(cursor){const match=cursor.match(/^(\d{1,16}):([a-f0-9-]{36})$/);if(!match||!Number.isSafeInteger(Number(match[1])))return json({error:'This gallery page is invalid. Return to the first page.'},400);where.push('(p.gallery_listed_at<? OR (p.gallery_listed_at=? AND p.id<?))');args.push(Number(match[1]),Number(match[1]),match[2]);}
 args.push(limit+1);
 const result=await db.prepare('SELECT p.id,p.name,p.revision,p.gallery_description,p.gallery_category,p.gallery_screens,p.gallery_listed_at,p.updated_at,m.id AS author_id,m.display_name AS author_name FROM public_apps p JOIN app_projects a ON a.id=p.app_id AND a.owner=p.owner LEFT JOIN author_profiles m ON m.owner=p.owner WHERE '+where.join(' AND ')+' ORDER BY p.gallery_listed_at DESC,p.id DESC LIMIT ?').bind(...args).all();
 const rows=result.results.slice(0,limit),last=rows.at(-1);
 return json({apps:rows.map(row=>({id:row.id,name:row.name,description:row.gallery_description,category:row.gallery_category,screens:row.gallery_screens,revision:row.revision,listedAt:row.gallery_listed_at,updatedAt:row.updated_at,url:'/share?id='+row.id,author:joinedAuthor(row)})),nextCursor:result.results.length>limit&&last?last.gallery_listed_at+':'+last.id:null});
}
export async function handlePublishing(request,env){
 const url=new URL(request.url),isGallery=url.pathname==='/api/public/gallery',publicMatch=url.pathname.match(/^\/api\/public\/apps\/([a-f0-9-]{36})$/),privateMatch=url.pathname.match(/^\/api\/apps\/([a-f0-9-]{36})\/publication$/);
 if(!publicMatch&&!privateMatch&&!isGallery)return json({error:'Published app not found.'},404);
 if(isGallery&&request.method!=='GET')return json({error:'Method not allowed.'},405);
 if(publicMatch&&request.method!=='GET')return json({error:'Method not allowed.'},405);
 const owner=request.headers.get('oai-authenticated-user-id');
 if(privateMatch&&!owner)return json({error:'Open your workspace to manage its publications.'},401);
 if(!env.DB)return json({error:'App storage is temporarily unavailable.'},503);
 try{
  if(isGallery)return await publicGallery(url,env.DB);
  if(publicMatch){
   const row=await env.DB.prepare('SELECT p.id,p.payload,p.revision,p.published_at,p.updated_at,m.id AS author_id,m.display_name AS author_name FROM public_apps p JOIN app_projects a ON a.id=p.app_id AND a.owner=p.owner LEFT JOIN author_profiles m ON m.owner=p.owner WHERE p.id=? AND a.deleted_at IS NULL').bind(publicMatch[1]).first();
   return row?json({app:JSON.parse(row.payload),revision:row.revision,publishedAt:row.published_at,updatedAt:row.updated_at,author:joinedAuthor(row)}):json({error:'This link is unavailable. Its owner may have unpublished the app.'},404);
  }
  if(!['GET','POST','PATCH','DELETE'].includes(request.method))return json({error:'Method not allowed.'},405);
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
  let gallery;try{gallery=gallerySettings(data,row||{});}catch(e){return json({error:e.message},400);}
  if(request.method==='PATCH'){
   if(!row)return json({error:'Publish this app before managing its gallery listing.'},404);
   if(gallery.listedAt)await ensureAuthor(env.DB,owner);
   const now=Date.now(),screens=Number(row.gallery_screens)||JSON.parse(row.payload).screens.length,saved=await env.DB.prepare('UPDATE public_apps SET gallery_listed_at=?,gallery_description=?,gallery_category=?,gallery_screens=?,revision=revision+1,updated_at=? WHERE owner=? AND app_id=? AND revision=?').bind(gallery.listedAt,gallery.description,gallery.category,screens,now,owner,appId,row.revision).run();
   if(!saved.meta.changes)return json({error:'Publication changed. Open its settings again.'},409);
   return json({publication:info({...row,revision:row.revision+1,updated_at:now,gallery_listed_at:gallery.listedAt,gallery_description:gallery.description,gallery_category:gallery.category})});
  }
  if(Number(data.sourceRevision)!==source.revision)return json({error:'The saved app changed. Reload its latest version before publishing.'},409);
  const id=row?.id||crypto.randomUUID(),include=data.includeStartingData===true;let app;
  try{app=publicSnapshot(JSON.parse(source.payload),id,include);}catch(e){return json({error:e.message},400);}
  await ensureAuthor(env.DB,owner);
  const now=Date.now(),payload=JSON.stringify(app);
  const saved=row?await env.DB.prepare('UPDATE public_apps SET name=?,payload=?,revision=revision+1,source_revision=?,include_starting_data=?,updated_at=?,gallery_listed_at=?,gallery_description=?,gallery_category=?,gallery_screens=? WHERE owner=? AND app_id=? AND revision=?').bind(app.name,payload,source.revision,include?1:0,now,gallery.listedAt,gallery.description,gallery.category,app.screens.length,owner,appId,row.revision).run():await env.DB.prepare('INSERT OR IGNORE INTO public_apps(id,owner,app_id,name,payload,revision,source_revision,include_starting_data,published_at,updated_at,gallery_listed_at,gallery_description,gallery_category,gallery_screens) VALUES(?,?,?,?,?,1,?,?,?,?,?,?,?,?)').bind(id,owner,appId,app.name,payload,source.revision,include?1:0,now,now,gallery.listedAt,gallery.description,gallery.category,app.screens.length).run();
  if(!saved.meta.changes)return json({error:'Publication changed in another tab. Close this dialog and open it again.'},409);
  return json({publication:info({id,revision:(row?.revision||0)+1,source_revision:source.revision,include_starting_data:include?1:0,published_at:row?.published_at||now,updated_at:now,gallery_listed_at:gallery.listedAt,gallery_description:gallery.description,gallery_category:gallery.category})});
 }catch{return json({error:'Publication storage is unavailable. Your private app is unchanged.'},503);}
}
