import {validateArtifact,artifactShape} from '../shared/guard.mjs';

export const MODEL='gpt-5.4-mini';
export const MAX_BUILDS=10;
export const DAILY_USD=1;
export const SHARED_DAILY_USD=1;
const RESERVE_USD=.1;
const terminal=new Set(['completed','failed','cancelled','uncertain']);
const schema={type:'object',additionalProperties:false,required:['title','summary','html','css','js','features','limitations'],properties:{
  title:{type:'string'},summary:{type:'string'},html:{type:'string'},css:{type:'string'},js:{type:'string'},
  features:{type:'array',items:{type:'string'}},limitations:{type:'array',items:{type:'string'}}}};
const instructions=`You build complete, small browser tools from descriptions, not canned templates. Return only the requested JSON structure.
Implement the user's actual requested calculations and interactions. Make practical assumptions rather than asking questions. For a revision, preserve existing useful behavior unless the user asks to change it.
html is a BODY FRAGMENT, css is plain CSS, js is plain vanilla JavaScript executed in an async function after the DOM exists. No scripts, event-handler attributes, inline CSS or document shell in html. No modules, dependencies, CDN, fetch, XHR, WebSocket, eval, new Function, workers, navigation, payment, wallet or credential forms. Do not claim a backend or external data connection exists.
The environment is an opaque sandbox with no direct storage or network. Use window.nodecraft.getState() for JSON state and window.nodecraft.setState(value) after changes; don't call localStorage. State starts as {}. Validate saved data before using it. Timers and local file inputs work. Download files with window.nodecraft.download(filename,text,mime).
For real Robinhood network reads ONLY, await window.nodecraft.readNetwork('mainnet' or 'testnet'). It returns {name,chainId,blockNumber,gasGwei,checkedAt,rpc}; show errors and timestamp. Mainnet 4663, testnet 46630, gas ETH. This adapter is not a wallet and cannot transact. Do not invent token prices, liquidity, earnings, balances or successful transactions. User-specified ETH/USD rates are labelled scenarios. No blockchain connection is needed for ordinary tools.
Use semantic HTML, visible labels, validation and helpful empty/error states. Complete all buttons. Before returning, check every DOM lookup against its actual HTML id: getElementById takes an id without #, querySelector takes a selector. Check that const bindings are never reassigned, all handlers exist, and defaults and restored state are valid. Render user input with textContent, not unsafe innerHTML. Responsive down to 300px. Restrained white interface, cobalt #2546e8, small lime #c3f53c accents, system sans serif, 16px body, clear 14px controls, no decorative metrics or marketing sections. Use SVG/CSS for charts if requested. Keep code compact, correct and self-contained; normally below 18000 characters total.
features lists implemented behaviors; limitations lists genuine missing capabilities, empty if none. summary briefly explains the tool or requested revision, in the language of the user's description. Do not provide a static mockup when a working local tool is possible.`;

function json(value,status=200){return new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json;charset=utf-8','cache-control':'no-store'}});}
function publicJob(row){return {id:row.id,projectId:row.project_id,status:row.status,prompt:JSON.parse(row.payload).prompt,artifact:row.artifact?JSON.parse(row.artifact):null,repairable:!!row.candidate,error:row.error,costUsd:row.cost_usd,inputTokens:row.input_tokens,outputTokens:row.output_tokens,createdAt:row.created_at,updatedAt:row.updated_at,model:MODEL};}
async function getJob(db,id,owner){return db.prepare('SELECT * FROM ai_builds WHERE id = ? AND owner = ?').bind(id,owner).first();}
function providerError(status,code){
  if(status===401)return 'The OpenAI key is unavailable or expired. Update the Site secret before trying again.';
  if(code==='insufficient_quota')return 'The OpenAI project has no available API balance. Add API credit to that project, then submit a new build.';
  if(status===429)return 'OpenAI is rate-limiting this project. Wait before submitting another build.';
  return 'The AI provider could not finish this request. Your previous tool is unchanged.';
}
async function providerRequest(env,path,options={},fetcher=fetch){
  const response=await fetcher('https://api.openai.com/v1'+path,{...options,headers:{authorization:'Bearer '+env.OPENAI_API_KEY,'content-type':'application/json',...options.headers},signal:AbortSignal.timeout(25000)});
  const data=await response.json();
  if(!response.ok){const error=new Error(providerError(response.status,data.error?.code));error.confirmed=true;throw error;}
  return data;
}
async function settle(env,row,data){
  let status=data.status==='cancelled'?'cancelled':data.status==='completed'?'completed':['failed','incomplete'].includes(data.status)?'failed':data.status==='queued'?'queued':'running';
  let artifact=null,candidate=null,error=null;
  if(status==='completed')try{
    const text=(data.output||[]).flatMap(x=>x.content||[]).filter(c=>c.type==='output_text').map(c=>c.text).join('');
    if(!text)throw new Error('The model did not provide executable output. Change the description and try again.');
    candidate=artifactShape(JSON.parse(text));artifact=validateArtifact(candidate);
  }catch(e){status='failed';error=e instanceof SyntaxError?'The generated JavaScript needs a correction. Your previous tool is unchanged.':e.message;}
  if(status==='failed'&&!error)error=data.status==='incomplete'?'The tool exceeded the generation limit. Ask for a smaller tool or a narrower revision.':'The provider could not complete this build.';
  const input=Number(data.usage?.input_tokens)||0,output=Number(data.usage?.output_tokens)||0,cost=(input*.75+output*4.5)/1e6;
  await env.DB.prepare('UPDATE ai_builds SET status=?, artifact=?,candidate=?, error=?, input_tokens=?, output_tokens=?, cost_usd=?, updated_at=? WHERE id=? AND owner=? AND status NOT IN (\'completed\',\'failed\',\'cancelled\',\'uncertain\')').bind(status,artifact?JSON.stringify(artifact):null,candidate?JSON.stringify(candidate):null,error,input,output,cost,Date.now(),row.id,row.owner).run();
  return getJob(env.DB,row.id,row.owner);
}
export async function handleAi(request,env,fetcher=fetch){
  const url=new URL(request.url),owner=request.headers.get('oai-authenticated-user-id');
  if(!owner)return json({error:'Sign in to use the AI builder.'},401);
  if(!env.DB)return json({error:'Build storage is not available yet.'},503);
  if(request.method!=='GET'){
    const origin=request.headers.get('origin');
    if(origin&&origin!==url.origin)return json({error:'This build must be submitted from the Site.'},403);
  }
  try{
    if(url.pathname==='/api/ai/status'&&request.method==='GET'){
      const now=Date.now(),day=now-86400000,active="('submitting','queued','running','uncertain')";
      const usage=await env.DB.prepare(`SELECT COUNT(*) AS builds,COALESCE(SUM(cost_usd),0) AS spent,COALESCE(SUM(CASE WHEN status IN ${active} THEN ? ELSE 0 END),0) AS reserved,COALESCE(SUM(CASE WHEN status IN ${active} THEN ? ELSE cost_usd END),0) AS committed,COALESCE(SUM(CASE WHEN status IN ${active} THEN 1 ELSE 0 END),0) AS active,MIN(created_at) AS oldest,MAX(created_at) AS latest FROM ai_builds WHERE owner=? AND created_at>?`).bind(RESERVE_USD,RESERVE_USD,owner,day).first();
      const shared=await env.DB.prepare(`SELECT COALESCE(SUM(CASE WHEN status IN ${active} THEN ? ELSE cost_usd END),0) AS committed,COALESCE(SUM(CASE WHEN status IN ${active} THEN ? ELSE 0 END),0) AS reserved,COALESCE(SUM(CASE WHEN status NOT IN ${active} THEN cost_usd ELSE 0 END),0) AS settled,MIN(created_at) AS oldest FROM ai_builds WHERE created_at>?`).bind(RESERVE_USD,RESERVE_USD,day).first();
      const controls=env.ABUSE_CONTROLS===true,personalLimit=env.MAX_OWNER_BUILDS||MAX_BUILDS;
      const address=controls?await env.DB.prepare(`SELECT COUNT(*) AS count,COALESCE(SUM(CASE WHEN status IN ${active} THEN 1 ELSE 0 END),0) AS active,MIN(created_at) AS oldest FROM ai_builds WHERE requester_key=? AND created_at>?`).bind(env.CLIENT_KEY||'',day).first():{count:0,active:0};
      const blockReasons=[];
      if(!env.OPENAI_API_KEY)blockReasons.push('AI provider is not configured.');
      if(usage.builds>=personalLimit)blockReasons.push('Your rolling 24-hour request limit is used.');
      if(usage.committed+RESERVE_USD>DAILY_USD)blockReasons.push('Your rolling 24-hour AI allowance is used.');
      if(shared.committed+RESERVE_USD>SHARED_DAILY_USD)blockReasons.push('The shared rolling 24-hour AI allowance is used.');
      if(controls&&usage.active>0)blockReasons.push('A saved request is still active or awaiting confirmation. Check that request before starting another.');
      if(controls&&usage.latest>now-10000)blockReasons.push('Wait 10 seconds between new requests.');
      if(controls&&address.count>=10)blockReasons.push('This network has reached its rolling 24-hour request limit.');
      if(controls&&address.active>=2)blockReasons.push('Two requests are already active on this network.');
      const recent=await env.DB.prepare('SELECT id,status,cost_usd,input_tokens,output_tokens,created_at FROM ai_builds WHERE owner=? AND created_at>? ORDER BY created_at DESC LIMIT 20').bind(owner,day).all();
      return json({personalLimit,sharedDailyLimitUsd:SHARED_DAILY_USD,sharedQuotaAvailable:shared.committed+RESERVE_USD<=SHARED_DAILY_USD,configured:!!env.OPENAI_API_KEY,model:MODEL,builds:usage.builds,remaining:Math.max(0,Math.min(personalLimit-usage.builds,controls?10-address.count:personalLimit)),spentUsd:usage.spent,reservedUsd:usage.reserved,dailyLimitUsd:DAILY_USD,ownerCommittedUsd:usage.committed,sharedCommittedUsd:shared.committed,sharedReservedUsd:shared.reserved,sharedSettledUsd:shared.settled,sharedRemainingUsd:Math.max(0,SHARED_DAILY_USD-shared.committed),reservationPerRequestUsd:RESERVE_USD,canCreateBuild:blockReasons.length===0,blockReasons,checkedAt:now,nextPersonalReleaseAt:usage.oldest?usage.oldest+86400000:null,nextSharedReleaseAt:shared.oldest?shared.oldest+86400000:null,cooldownUntil:controls&&usage.latest>now-10000?usage.latest+10000:null,recent:recent.results.map(row=>({id:row.id,status:row.status,costUsd:row.cost_usd,inputTokens:row.input_tokens,outputTokens:row.output_tokens,createdAt:row.created_at,reservedUsd:['submitting','queued','running','uncertain'].includes(row.status)?RESERVE_USD:0}))});
    }
    const match=url.pathname.match(/^\/api\/builds\/([a-f0-9-]{36})(\/cancel|\/recheck)?$/);
    if(match){
      let row=await getJob(env.DB,match[1],owner);if(!row)return json({error:'This saved build was not found.'},404);
      if(match[2]==='/recheck'&&request.method==='POST'){
        if(!row.provider_id)return json({error:'This request has no confirmed provider response to retrieve. No new generation was started.'},409);
        if(row.status!=='completed'&&row.status!=='cancelled'){
          const data=await providerRequest(env,'/responses/'+encodeURIComponent(row.provider_id),{},fetcher);
          await env.DB.prepare('UPDATE ai_builds SET status=\'running\',error=NULL WHERE id=? AND owner=?').bind(row.id,owner).run();
          row=await settle(env,row,data);
        }
      }else if(match[2]==='/cancel'&&request.method==='POST'){
        if(!terminal.has(row.status)){
          await env.DB.prepare('UPDATE ai_builds SET cancel_requested=1 WHERE id=? AND owner=?').bind(row.id,owner).run();
          if(row.provider_id){const data=await providerRequest(env,'/responses/'+encodeURIComponent(row.provider_id)+'/cancel',{method:'POST'},fetcher);row=await settle(env,row,data);}
        }
      }else if(!match[2]&&request.method==='GET'){
        if(!terminal.has(row.status)&&row.provider_id&&(!env.ABUSE_CONTROLS||Date.now()-row.updated_at>=1500)){const data=await providerRequest(env,'/responses/'+encodeURIComponent(row.provider_id),{},fetcher);row=await settle(env,row,data);}
        else if(row.status==='submitting'&&Date.now()-row.updated_at>90000){
          await env.DB.prepare('UPDATE ai_builds SET status=\'uncertain\',error=? WHERE id=? AND owner=? AND provider_id IS NULL').bind('Could not confirm the provider request. No automatic retry was made; check OpenAI activity before starting another build.',row.id,owner).run();row=await getJob(env.DB,row.id,owner);
        }
      }else return json({error:'Unsupported operation.'},405);
      return json(publicJob(row));
    }
    if(url.pathname!=='/api/builds'||request.method!=='POST')return json({error:'Not found.'},404);
    if(!env.OPENAI_API_KEY)return json({error:'The AI provider has not been configured.'},503);
    if(!request.headers.get('content-type')?.includes('application/json'))return json({error:'Send a JSON build description.'},415);
    const raw=await request.text();if(raw.length>140000)return json({error:'This build request is too large.'},413);
    let payload;try{payload=JSON.parse(raw);}catch{return json({error:'The build request is not valid JSON.'},400);}
    if(!/^[a-f0-9-]{36}$/.test(payload.id||'')||typeof payload.projectId!=='string'||payload.projectId.length>80||typeof payload.prompt!=='string'||payload.prompt.trim().length<10||payload.prompt.length>6000)return json({error:'Describe a tool in 10 to 6,000 characters.'},400);
    const existing=await getJob(env.DB,payload.id,owner);if(existing)return json(publicJob(existing));
    const collision=await env.DB.prepare('SELECT id FROM ai_builds WHERE id=?').bind(payload.id).first();if(collision)return json({error:'Choose a new build identifier.'},409);
    let base=null;if(payload.base)base=payload.repair===true?artifactShape(payload.base):validateArtifact(payload.base);
    if(payload.repairOf){const previous=await getJob(env.DB,payload.repairOf,owner);if(!previous||previous.project_id!==payload.projectId)return json({error:'The failed build was not found in this project.'},404);if(!terminal.has(previous.status))return json({error:'Wait for the saved build to finish before repairing it.'},409);if(!base&&(previous.candidate||previous.artifact))base=artifactShape(JSON.parse(previous.candidate||previous.artifact));}
    const repair=payload.repair===true,error=String(payload.error||'').slice(0,1500);
    const saved={prompt:repair?'Fix this tool. Keep its working behavior. Reported failure: '+error+'\nOriginal request: '+payload.prompt.trim():payload.prompt.trim(),base,repair},now=Date.now(),clientKey=env.CLIENT_KEY||'',controls=env.ABUSE_CONTROLS===true;
    const inserted=await env.DB.prepare('INSERT OR IGNORE INTO ai_builds (id,owner,project_id,status,payload,requester_key,created_at,updated_at) SELECT ?,?,?,\'submitting\',?,?,?,? WHERE (SELECT COUNT(*) FROM ai_builds WHERE owner=? AND created_at>?) < ? AND (SELECT COALESCE(SUM(CASE WHEN status IN (\'submitting\',\'queued\',\'running\',\'uncertain\') THEN ? ELSE cost_usd END),0) FROM ai_builds WHERE owner=? AND created_at>?) + ? <= ? AND (SELECT COALESCE(SUM(CASE WHEN status IN (\'submitting\',\'queued\',\'running\',\'uncertain\') THEN ? ELSE cost_usd END),0) FROM ai_builds WHERE created_at>?) + ? <= ? AND (?=0 OR ((SELECT COUNT(*) FROM ai_builds WHERE owner=? AND created_at>?)=0 AND (SELECT COUNT(*) FROM ai_builds WHERE owner=? AND created_at>? AND status IN (\'submitting\',\'queued\',\'running\',\'uncertain\'))=0 AND (SELECT COUNT(*) FROM ai_builds WHERE requester_key=? AND created_at>?)<10 AND (SELECT COUNT(*) FROM ai_builds WHERE requester_key=? AND created_at>? AND status IN (\'submitting\',\'queued\',\'running\',\'uncertain\'))<2))').bind(payload.id,owner,payload.projectId,JSON.stringify(saved),clientKey,now,now,owner,now-86400000,env.MAX_OWNER_BUILDS||MAX_BUILDS,RESERVE_USD,owner,now-86400000,RESERVE_USD,DAILY_USD,RESERVE_USD,now-86400000,RESERVE_USD,SHARED_DAILY_USD,controls?1:0,owner,now-10000,owner,now-86400000,clientKey,now-86400000,clientKey,now-86400000).run();
    if(!inserted.meta.changes){const row=await getJob(env.DB,payload.id,owner);return row?json(publicJob(row)):json({error:'AI allowance or request limit reached. Wait 10 seconds after a build; one build can run per account. Daily account, network and shared allowances use a rolling 24-hour window. Editing and running finished apps remain available.'},429);}
    try{
      const data=await providerRequest(env,'/responses',{method:'POST',body:JSON.stringify({model:MODEL,background:true,store:true,max_output_tokens:10000,reasoning:{effort:'low'},instructions,input:base?'Revise this existing tool according to the request.\nCURRENT TOOL:\n'+JSON.stringify(base)+'\nUSER REQUEST:\n'+saved.prompt:saved.prompt,text:{format:{type:'json_schema',name:'browser_tool',strict:true,schema}},metadata:{application:'nodecraft-rh',build_id:payload.id}})},fetcher);
      await env.DB.prepare('UPDATE ai_builds SET provider_id=?,updated_at=? WHERE id=? AND owner=?').bind(data.id,Date.now(),payload.id,owner).run();
      let row=await getJob(env.DB,payload.id,owner);
      if(row.cancel_requested&&!terminal.has(data.status)){const cancelled=await providerRequest(env,'/responses/'+encodeURIComponent(data.id)+'/cancel',{method:'POST'},fetcher);row=await settle(env,row,cancelled);}
      else row=await settle(env,row,data);
      return json(publicJob(row),202);
    }catch(e){
      const error=e.confirmed?e.message:'Could not confirm the provider response. No automatic retry was made; check OpenAI activity before starting another build.';
      await env.DB.prepare('UPDATE ai_builds SET status=?,error=?,updated_at=? WHERE id=? AND owner=?').bind(e.confirmed?'failed':'uncertain',error,Date.now(),payload.id,owner).run();
      await env.REPORT_EVENT?.('error','ai_provider',e.confirmed?'An AI provider request failed.':'An AI submission outcome is uncertain. No automatic resubmission was made.');
      return json(publicJob(await getJob(env.DB,payload.id,owner)));
    }
  }catch(e){
    if(e instanceof SyntaxError)return json({error:'The previous tool contains invalid JavaScript. Correct it before requesting a revision.'},400);
    await env.REPORT_EVENT?.('error','ai_operation','An AI operation failed. Saved requests were retained for rechecking.');
    return json({error:'The builder could not finish this operation. Your saved work is unchanged.'},500);
  }
}
