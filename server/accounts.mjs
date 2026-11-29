import {randomBytes,createHmac,timingSafeEqual} from 'node:crypto';
import {takeLimit,rateResponse,clientKey} from './limits.mjs';
import {getPool,postgresAdapter} from './postgres.mjs';
import {transferAuthorProfile} from './profile-transfer.mjs';
const json=(data,status=200)=>Response.json(data,{status,headers:{'cache-control':'no-store'}});
const digest=token=>createHmac('sha256',process.env.BETTER_AUTH_SECRET).update('nodra-recovery:'+token).digest('hex');
async function newKit(owner){const recoveryCode=randomBytes(32).toString('base64url');await getPool().query('INSERT INTO account_recovery(owner,token_hash,created_at,used_at) VALUES($1,$2,$3,NULL) ON CONFLICT(owner) DO UPDATE SET token_hash=EXCLUDED.token_hash,created_at=EXCLUDED.created_at,used_at=NULL',[owner,digest(recoveryCode),Date.now()]);return recoveryCode;}
export async function transferGuest({anonymousUser,newUser}){
 const old=anonymousUser.user.id,owner=newUser.user.id;if(old===owner||newUser.user.isAnonymous)return;
 const client=await getPool().connect();
 try{
  await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock(46630001)');
  const apps=await client.query('SELECT id,payload FROM app_projects WHERE owner=$1',[old]);
  for(const row of apps.rows){const collision=await client.query('SELECT id FROM app_projects WHERE owner=$1 AND id=$2',[owner,row.id]);if(collision.rowCount){const id=crypto.randomUUID(),app=JSON.parse(row.payload);app.id=id;await client.query('UPDATE app_projects SET id=$1,payload=$2 WHERE owner=$3 AND id=$4',[id,JSON.stringify(app),old,row.id]);for(const table of ['public_apps','app_versions','market_publications'])await client.query('UPDATE '+table+' SET app_id=$1 WHERE owner=$2 AND app_id=$3',[id,old,row.id]);}}
  await transferAuthorProfile(client,old,owner);
  // Legacy guest publications keep their already-paid/grandfathered publishing credit.
  await client.query('INSERT INTO market_publications(owner,app_id,order_id,paid_at) SELECT $1,app_id,order_id,paid_at FROM market_publications WHERE owner=$2 ON CONFLICT(owner,app_id) DO NOTHING',[owner,old]);
  await client.query('DELETE FROM market_publications WHERE owner=$1',[old]);
  for(const table of ['app_projects','public_apps','app_versions','ai_builds','support_tickets'])await client.query('UPDATE '+table+' SET owner=$1 WHERE owner=$2',[owner,old]);
  await client.query('UPDATE app_projects SET archived_at=$1 WHERE owner=$2 AND id IN (SELECT id FROM app_projects WHERE owner=$2 AND archived_at IS NULL AND deleted_at IS NULL ORDER BY updated_at DESC OFFSET 20)',[Date.now(),owner]);
  await client.query('INSERT INTO workspace_links(source_owner,owner,created_at) VALUES($1,$2,$3) ON CONFLICT(source_owner) DO UPDATE SET owner=EXCLUDED.owner',[old,owner,Date.now()]);
  await client.query('COMMIT');
 }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
}
export async function handleAccount(request,auth,session){
 const url=new URL(request.url),path=url.pathname;
 if(request.method!=='POST')return json({error:'Method not allowed.'},405);
 if(request.headers.get('origin')!==url.origin)return json({error:'Open Account from NODRA.'},403);
 if(!request.headers.get('content-type')?.startsWith('application/json'))return json({error:'Send account settings as JSON.'},415);
 const raw=await request.text();if(raw.length>4000)return json({error:'Account request is too large.'},413);let data;try{data=JSON.parse(raw);}catch{return json({error:'Invalid account settings.'},400);}
 const db=postgresAdapter(getPool()),limit=await takeLimit(db,'recovery:'+clientKey(request),5,3600);if(!limit.allowed)return rateResponse(limit);
 if(path==='/api/account/recovery/new'){
  if(!session||session.user.isAnonymous)return json({error:'Create an account or sign in first.'},401);
  try{await auth.api.verifyPassword({headers:request.headers,body:{password:String(data.password||'')}});}catch{return json({error:'Check your current password.'},400);}
  return json({recoveryCode:await newKit(session.user.id),email:session.user.email});
 }
 if(path!=='/api/account/recover')return json({error:'Account action not found.'},404);
 const email=String(data.email||'').trim().toLowerCase(),code=String(data.recoveryCode||'').trim(),password=String(data.newPassword||'');
 if(password.length<12||password.length>128)return json({error:'Use a new password with 12–128 characters.'},400);
 const emailLimit=await takeLimit(db,'recovery-email:'+digest(email),5,3600);if(!emailLimit.allowed)return rateResponse(emailLimit);
 const user=await getPool().query('SELECT u.id,r.token_hash,r.used_at FROM "user" u JOIN account_recovery r ON r.owner=u.id WHERE lower(u.email)=$1 AND u."isAnonymous"=false',[email]);
 const row=user.rows[0],given=Buffer.from(digest(code),'hex'),expected=Buffer.from(row?.token_hash||'0'.repeat(64),'hex');
 if(!row||row.used_at||code.length!==43||!timingSafeEqual(given,expected))return json({error:'The email or recovery code is invalid. Use the latest unused Recovery Kit.'},400);
 const now=Date.now(),claimed=await getPool().query('UPDATE account_recovery SET used_at=$1 WHERE owner=$2 AND token_hash=$3 AND used_at IS NULL RETURNING owner',[now,row.id,row.token_hash]);
 if(!claimed.rowCount)return json({error:'That recovery code has already been used.'},400);
 try{
  const token=randomBytes(32).toString('base64url'),context=await auth.$context;
  await context.internalAdapter.createVerificationValue({identifier:'reset-password:'+token,value:row.id,expiresAt:new Date(now+60000)});
  await auth.api.resetPassword({body:{token,newPassword:password}});
  return json({recoveryCode:await newKit(row.id),email,message:'Password reset. Previous sessions were signed out. Save this replacement Recovery Kit, then sign in.'});
 }catch(e){await getPool().query('UPDATE account_recovery SET used_at=NULL WHERE owner=$1 AND used_at=$2',[row.id,now]);throw e;}
}
