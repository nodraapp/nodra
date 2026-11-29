import {assets} from '../.sites-runtime/assets.generated.mjs';
import {handleAi} from './ai.mjs';
import {handleSupport} from './support.mjs';
import {handleApps} from './apps.mjs';
import {handlePublishing} from './publishing.mjs';
import {handleProfiles} from './profiles.mjs';
import {handleMarket} from './market.mjs';

export default {async fetch(request,env,ctx){
  const url=new URL(request.url);
  if(url.pathname==='/api/health'&&request.method==='GET'){try{await env.DB.prepare('SELECT 1 AS ok').first();return Response.json({service:'NODRA',storage:'available',aiConfigured:!!env.OPENAI_API_KEY,checkedAt:new Date().toISOString()},{headers:{'cache-control':'no-store'}});}catch{return Response.json({error:'Storage unavailable.'},{status:503});}}
  if(url.pathname==='/api/profile'||url.pathname.startsWith('/api/public/authors/'))return handleProfiles(request,env);
  if(url.pathname.startsWith('/api/market/'))return handleMarket(request,env);
  if(url.pathname.startsWith('/api/public/')||/\/publication$/.test(url.pathname))return handlePublishing(request,env);
  if(url.pathname==='/api/support')return handleSupport(request,env);
  if(url.pathname.startsWith('/api/apps'))return handleApps(request,env);
  if(url.pathname.startsWith('/api/')){const operation=handleAi(request,env);ctx?.waitUntil(operation.then(()=>{}).catch(()=>{}));return operation;}
  if(!['GET','HEAD'].includes(request.method))return new Response('Method not allowed',{status:405});
  const path=url.pathname==='/'?'/index.html':assets[url.pathname]?url.pathname:url.pathname+'.html';
  const asset=assets[path];if(!asset)return new Response('Not found',{status:404});
  const headers={'content-type':asset.type,'cache-control':'no-cache','x-content-type-options':'nosniff','referrer-policy':'same-origin'};
  return new Response(request.method==='HEAD'?null:Uint8Array.from(atob(asset.body),c=>c.charCodeAt(0)),{headers});
}};
