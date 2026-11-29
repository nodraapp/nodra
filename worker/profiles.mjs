import {authorSummary,profileFields,nodraAuthor} from '../shared/authors.mjs';
const json=(data,status=200)=>Response.json(data,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
export async function ensureAuthor(db,owner){
 let row=await db.prepare('SELECT * FROM author_profiles WHERE owner=?').bind(owner).first();if(row)return row;
 const id=crypto.randomUUID(),now=Date.now();
 await db.prepare('INSERT OR IGNORE INTO author_profiles(owner,id,display_name,bio,revision,created_at,updated_at) VALUES(?,?,?,?,1,?,?)').bind(owner,id,'Maker '+id.slice(0,6),'',now,now).run();
 row=await db.prepare('SELECT * FROM author_profiles WHERE owner=?').bind(owner).first();if(!row)throw Error('Author profile could not be prepared.');return row;
}
export async function resolveAuthor(db,id){
 return await db.prepare('SELECT * FROM author_profiles WHERE id=?').bind(id).first()||await db.prepare('SELECT a.* FROM author_profile_aliases l JOIN author_profiles a ON a.id=l.author_id WHERE l.alias_id=?').bind(id).first();
}
export async function handleProfiles(request,env){
 const url=new URL(request.url),publicMatch=url.pathname.match(/^\/api\/public\/authors\/(nodra|[a-f0-9-]{36})$/),privatePath=url.pathname==='/api/profile';
 if(!publicMatch&&!privatePath)return json({error:'Author profile not found.'},404);
 if(publicMatch&&request.method!=='GET')return json({error:'Method not allowed.'},405);
 if(publicMatch?.[1]==='nodra')return json({author:nodraAuthor});
 if(!env.DB)return json({error:'Profiles are temporarily unavailable.'},503);
 try{
  if(publicMatch){
   const row=await resolveAuthor(env.DB,publicMatch[1]);if(!row)return json({error:'This author profile could not be found.'},404);
   const count=await env.DB.prepare('SELECT COUNT(*) AS total FROM public_apps p JOIN app_projects a ON a.id=p.app_id AND a.owner=p.owner WHERE p.owner=? AND p.gallery_listed_at IS NOT NULL AND a.deleted_at IS NULL').bind(row.owner).first();
   return json({author:{...authorSummary(row),appCount:Number(count.total)}});
  }
  const owner=request.headers.get('oai-authenticated-user-id');if(!owner)return json({error:'Open your workspace to edit your author profile.'},401);
  if(!['GET','PUT'].includes(request.method))return json({error:'Method not allowed.'},405);
  const prior=await env.DB.prepare('SELECT * FROM author_profiles WHERE owner=?').bind(owner).first();
  if(request.method==='GET')return json({profile:prior?{...authorSummary(prior),revision:prior.revision}:null});
  if(request.headers.get('origin')!==url.origin)return json({error:'Edit your author profile from NODRA.'},403);
  if(!request.headers.get('content-type')?.startsWith('application/json'))return json({error:'Send your profile as JSON.'},415);
  if(Number(request.headers.get('content-length'))>2048)return json({error:'Keep profile settings under 2 KB.'},413);
  const raw=await request.text();if(raw.length>2048)return json({error:'Keep profile settings under 2 KB.'},413);let data;
  try{data=JSON.parse(raw);}catch{return json({error:'Invalid profile settings.'},400);}
  if(!data||typeof data!=='object'||Array.isArray(data))return json({error:'Invalid profile settings.'},400);
  const revision=Number(data.baseRevision);if(!Number.isInteger(revision)||revision!==(prior?.revision||0))return json({error:'Your profile changed in another tab. Reload it before saving.'},409);
  let fields;try{fields=profileFields(data);}catch(e){return json({error:e.message},400);}
  const id=prior?.id||crypto.randomUUID(),now=Date.now();
  const result=prior?await env.DB.prepare('UPDATE author_profiles SET display_name=?,bio=?,revision=revision+1,updated_at=? WHERE owner=? AND revision=?').bind(fields.displayName,fields.bio,now,owner,revision).run():await env.DB.prepare('INSERT OR IGNORE INTO author_profiles(owner,id,display_name,bio,revision,created_at,updated_at) VALUES(?,?,?,?,1,?,?)').bind(owner,id,fields.displayName,fields.bio,now,now).run();
  if(!result.meta.changes)return json({error:'Your profile changed in another tab. Reload it before saving.'},409);
  return json({profile:{...authorSummary({id,display_name:fields.displayName,bio:fields.bio}),revision:revision+1}});
 }catch{return json({error:'Profiles are temporarily unavailable. Your apps are unchanged.'},503);}
}
