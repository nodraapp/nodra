import {publicationGrant,licenseSummary,carryGrant} from '../shared/app-licenses.mjs';
import {publicSnapshot,gallerySettings} from '../shared/publishing.mjs';
import {galleryCategories} from '../shared/gallery-catalog.mjs';
import {joinedAuthor} from '../shared/authors.mjs';
import {ensureAuthor,resolveAuthor} from './profiles.mjs';
import {offerFields,offerSummary} from '../shared/market.mjs';
import {publicationCredit,purchasedApp} from './market.mjs';
const json=(data,status=200)=>Response.json(data,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
const grantFor=row=>row?.payload?licenseSummary(JSON.parse(row.payload)):null;
const info=row=>({...offerSummary(row),license:grantFor(row),id:row.id,revision:row.revision,sourceRevision:row.source_revision,includeStartingData:!!row.include_starting_data,publishedAt:row.published_at,updatedAt:row.updated_at,url:'/share?id='+row.id,listedInGallery:!!row.gallery_listed_at,galleryDescription:row.gallery_description||'',galleryCategory:row.gallery_category||'Everyday tools'});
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
 const result=await db.prepare('SELECT p.id,p.name,p.revision,p.gallery_description,p.gallery_category,p.gallery_screens,p.gallery_listed_at,p.updated_at,p.access_mode,p.price_units,p.payout_address,m.id AS author_id,m.display_name AS author_name FROM public_apps p JOIN app_projects a ON a.id=p.app_id AND a.owner=p.owner LEFT JOIN author_profiles m ON m.owner=p.owner WHERE '+where.join(' AND ')+' ORDER BY p.gallery_listed_at DESC,p.id DESC LIMIT ?').bind(...args).all();
 const rows=result.results.slice(0,limit),last=rows.at(-1);
 const stats=await db.prepare('SELECT COUNT(*) AS apps,COUNT(DISTINCT p.owner) AS makers FROM public_apps p JOIN app_projects a ON a.id=p.app_id AND a.owner=p.owner WHERE p.gallery_listed_at IS NOT NULL AND a.deleted_at IS NULL').first();
 return json({stats:{communityApps:Number(stats.apps),communityMakers:Number(stats.makers)},apps:rows.map(row=>({id:row.id,name:row.name,description:row.gallery_description,category:row.gallery_category,screens:row.gallery_screens,revision:row.revision,listedAt:row.gallery_listed_at,updatedAt:row.updated_at,url:'/share?id='+row.id,author:joinedAuthor(row),...offerSummary(row)})),nextCursor:result.results.length>limit&&last?last.gallery_listed_at+':'+last.id:null});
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
   const bought=await purchasedApp(env.DB,owner,publicMatch[1]);if(bought)return json({app:JSON.parse(bought.payload),revision:bought.revision,purchased:true,author:joinedAuthor(bought)});
   const row=await env.DB.prepare('SELECT p.id,p.owner,p.name,p.gallery_description,p.gallery_screens,p.payload,p.revision,p.published_at,p.updated_at,p.access_mode,p.price_units,p.payout_address,m.id AS author_id,m.display_name AS author_name FROM public_apps p JOIN app_projects a ON a.id=p.app_id AND a.owner=p.owner LEFT JOIN author_profiles m ON m.owner=p.owner WHERE p.id=? AND a.deleted_at IS NULL').bind(publicMatch[1]).first();
   if(row?.access_mode==='paid'&&row.owner!==owner)return json({requiresPurchase:true,listing:{id:row.id,name:row.name,description:row.gallery_description,screens:row.gallery_screens,revision:row.revision,author:joinedAuthor(row),license:grantFor(row),...offerSummary(row)}},402);
   return row?json({app:JSON.parse(row.payload),revision:row.revision,publishedAt:row.published_at,updatedAt:row.updated_at,author:joinedAuthor(row)}):json({error:'This link is unavailable. Its owner may have unpublished the app.'},404);
  }
  if(!['GET','POST','PATCH','DELETE'].includes(request.method))return json({error:'Method not allowed.'},405);
  const appId=privateMatch[1];
  const source=await env.DB.prepare('SELECT payload,revision,deleted_at FROM app_projects WHERE owner=? AND id=?').bind(owner,appId).first();
  if(!source||source.deleted_at)return json({error:'Save an active app in your workspace first.'},404);
  const row=await env.DB.prepare('SELECT * FROM public_apps WHERE owner=? AND app_id=?').bind(owner,appId).first();
  if(request.method==='GET')return json({publication:row?info(row):null,feeRequired:!!env.MARKET_ENABLED&&!await publicationCredit(env.DB,owner,appId),marketEnabled:!!env.MARKET_ENABLED});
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
  let offer;try{offer=offerFields(data,row);}catch(e){return json({error:e.message},400);}
  let payout=null;if(offer.mode==='paid'){if(!env.MARKET_ENABLED)return json({error:'Paid publishing is unavailable in this environment.'},503);const wallet=await env.DB.prepare('SELECT address FROM market_wallets WHERE owner=?').bind(owner).first();if(!wallet)return json({error:'Connect a payout wallet in Purchases & earnings before selling an app.'},409);payout=wallet.address;}
  const author=await ensureAuthor(env.DB,owner);
  try{const grant=await publicationGrant(data,row?JSON.parse(row.payload):null,author,offer.mode);if(!row)carryGrant(app);delete app.license;if(grant)app.license=grant;}catch(e){return json({error:e.message},400);}
  if(env.MARKET_ENABLED&&!await publicationCredit(env.DB,owner,appId))return json({error:'Pay the $1 publishing fee in NDRA for this app, then publish. Saving privately and later updates are free.',requiresPublicationFee:true},402);
  const now=Date.now(),payload=JSON.stringify(app);
  const saved=row?await env.DB.prepare('UPDATE public_apps SET name=?,payload=?,revision=revision+1,source_revision=?,include_starting_data=?,updated_at=?,gallery_listed_at=?,gallery_description=?,gallery_category=?,gallery_screens=?,access_mode=?,price_units=?,payout_address=? WHERE owner=? AND app_id=? AND revision=?').bind(app.name,payload,source.revision,include?1:0,now,gallery.listedAt,gallery.description,gallery.category,app.screens.length,offer.mode,offer.priceUnits,payout,owner,appId,row.revision).run():await env.DB.prepare('INSERT OR IGNORE INTO public_apps(id,owner,app_id,name,payload,revision,source_revision,include_starting_data,published_at,updated_at,gallery_listed_at,gallery_description,gallery_category,gallery_screens,access_mode,price_units,payout_address) VALUES(?,?,?,?,?,1,?,?,?,?,?,?,?,?,?,?,?)').bind(id,owner,appId,app.name,payload,source.revision,include?1:0,now,now,gallery.listedAt,gallery.description,gallery.category,app.screens.length,offer.mode,offer.priceUnits,payout).run();
  if(!saved.meta.changes)return json({error:'Publication changed in another tab. Close this dialog and open it again.'},409);
  return json({publication:info({id,payload,revision:(row?.revision||0)+1,source_revision:source.revision,include_starting_data:include?1:0,published_at:row?.published_at||now,updated_at:now,gallery_listed_at:gallery.listedAt,gallery_description:gallery.description,gallery_category:gallery.category,access_mode:offer.mode,price_units:offer.priceUnits,payout_address:payout})});
 }catch{return json({error:'Publication storage is unavailable. Your private app is unchanged.'},503);}
}
