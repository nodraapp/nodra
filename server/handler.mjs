import {getAuth} from './auth.mjs';
import {getPool,postgresAdapter} from './postgres.mjs';
import {handleApps} from '../worker/apps.mjs';
import {handleAi} from '../worker/ai.mjs';
import {handlePublishing} from '../worker/publishing.mjs';
import {handleProfiles} from '../worker/profiles.mjs';
import {handleMarket} from '../worker/market.mjs';
import {chainClient,feeQuote,verifyWallet,verifyPayment} from './market-chain.mjs';
import {createSiweMessage} from 'viem/siwe';
import {getAddress} from 'viem';
import {handleSupport} from '../worker/support.mjs';
import {handleAccount} from './accounts.mjs';
import {clientKey,takeLimit,rateResponse} from './limits.mjs';
import {handleOperations,reportEvent} from './operations.mjs';
const json=(data,status=200)=>Response.json(data,{status,headers:{'cache-control':'no-store'}});
export async function handleRequest(request){
 try{
  const url=new URL(request.url);
  const env={DB:postgresAdapter(getPool()),OPENAI_API_KEY:process.env.OPENAI_API_KEY,MARKET_ENABLED:true,MARKET_PAUSED:process.env.NODRA_MARKET_PAUSED==='1',CHAIN:{feeQuote,verifyWallet,verifyPayment,head:()=>chainClient().getBlockNumber(),walletMessage:(address,origin,nonce,expires)=>createSiweMessage({address:getAddress(address),chainId:4663,domain:new URL(origin).host,uri:origin,version:'1',nonce,issuedAt:new Date(),expirationTime:new Date(expires),statement:'Link this wallet to your NODRA account for app purchases and author payouts. This does not send tokens.'})}};
  if(url.pathname.startsWith('/api/ops/')||url.pathname==='/api/maintenance')return await handleOperations(request);
  if(url.pathname==='/api/health'&&request.method==='GET'){
   await getPool().query('SELECT 1');
   return json({service:'NODRA',storage:'available',aiConfigured:!!process.env.OPENAI_API_KEY,checkedAt:new Date().toISOString()});
  }
  if(url.pathname.startsWith('/api/public/authors/'))return await handleProfiles(request,env);
  if(url.pathname.startsWith('/api/public/')){const session=url.pathname.startsWith('/api/public/apps/')?await getAuth().api.getSession({headers:request.headers}):null;const headers=new Headers(request.headers);headers.delete('oai-authenticated-user-id');if(session)headers.set('oai-authenticated-user-id',session.user.id);return await handlePublishing(new Request(request,{headers}),env);}
  if(url.pathname==='/api/market/config')return await handleMarket(request,env);
  const auth=getAuth();
  if(url.pathname.startsWith('/api/auth/')){
   if(request.method==='POST'){
    const group=url.pathname==='/api/auth/sign-up/email'?'signup':url.pathname==='/api/auth/sign-in/anonymous'?'guest':'signin';
    const limit=await takeLimit(env.DB,'auth:'+group+':'+clientKey(request),group==='signup'?5:group==='guest'?20:15,group==='signup'?86400:group==='guest'?3600:60);if(!limit.allowed)return rateResponse(limit);
   }
   if(url.pathname==='/api/auth/request-password-reset')return json({error:'Use your Recovery Kit from Account → Use Recovery Kit.'},400);
   return await auth.handler(request);
  }
  const session=await auth.api.getSession({headers:request.headers});
  if(url.pathname==='/api/platform'){const linked=session&&!session.user.isAnonymous?(await getPool().query('SELECT source_owner FROM workspace_links WHERE owner=$1 ORDER BY created_at DESC LIMIT 100',[session.user.id])).rows.map(r=>r.source_owner):[];return json({platform:'vercel',userId:session?.user.id??null,anonymous:session?.user.isAnonymous!==false,name:session?.user.name,email:session?.user.isAnonymous?undefined:session?.user.email,linkedFrom:linked});}
  if(url.pathname.startsWith('/api/account/'))return await handleAccount(request,auth,session);
  if(!session)return json({error:'Your guest session expired. Reload to open a new workspace; export any open draft first.'},401);
  // Sites identity headers are never accepted from the public internet.
  const headers=new Headers(request.headers);headers.set('oai-authenticated-user-id',session.user.id);
  const trusted=new Request(request,{headers});
  env.CLIENT_KEY=clientKey(request);env.MAX_OWNER_BUILDS=session.user.isAnonymous?2:10;env.ABUSE_CONTROLS=true;env.REPORT_EVENT=reportEvent;
  env.MARKET_GUEST=!!session.user.isAnonymous;
  if(url.pathname.startsWith('/api/market/')){const limit=await takeLimit(env.DB,'market:'+session.user.id,50,60);if(!limit.allowed)return rateResponse(limit);return await handleMarket(trusted,env);}
  if(url.pathname==='/api/profile')return await handleProfiles(trusted,env);
  if(url.pathname==='/api/support')return await handleSupport(trusted,env);
  if(/\/publication$/.test(url.pathname))return await handlePublishing(trusted,env);
  if(url.pathname.startsWith('/api/apps'))return await handleApps(trusted,env);
  return await handleAi(trusted,env);
 }catch(e){
  console.error('NODRA API unavailable:',e?.code||e?.name||'server error');
  await reportEvent('error','server','An API operation failed. Check server logs for its error code.');
  return json({error:'The server is temporarily unavailable. Your browser draft is unchanged; export JSON as a backup.'},503);
 }
}
