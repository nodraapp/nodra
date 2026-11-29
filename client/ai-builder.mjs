const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const active=new Set(['submitting','queued','running']);
export function createAiBuilder({getProject,persist,onBuild,onRestore,toast}){
  let health=null,cooldownRefresh;const polling=new Map();
  async function request(path,options={}){const r=await fetch(path,{...options,headers:{'content-type':'application/json',...options.headers}});let data;try{data=await r.json();}catch{throw new Error('The builder is unavailable. Your saved request is unchanged.');}if(!r.ok){const e=new Error(data.error||'The request failed.');e.status=r.status;throw e;}return data;}
  async function refresh(){clearTimeout(cooldownRefresh);try{health=await request('/api/ai/status');if(health.cooldownUntil>Date.now())cooldownRefresh=setTimeout(refresh,health.cooldownUntil-Date.now()+100);}catch(e){health={error:e.message};}render();}
  function render(){
    const p=getProject(),pending=p.pendingBuild,busy=pending&&active.has(pending.status);
    const provider=document.querySelector('#ai-provider');
    provider.textContent=health?.configured?'OpenAI / '+health.model:health?.error||(health?.configured===false?'AI provider not configured':'Checking AI builder…');
    provider.classList.toggle('unavailable',!!health?.error||health?.configured===false);
    const quota=health?.canCreateBuild===false||health?.sharedQuotaAvailable===false||health?.remaining===0;
    document.querySelector('#ai-budget').textContent=health?.configured?(quota?(health.blockReasons?.[0]||'The rolling 24-hour AI allowance is currently used.')+' Editing and running finished apps remain available.':health.remaining+' builds left / ~$'+Number(health.spentUsd).toFixed(3)+' API usage in 24 h / shared allowance $'+Number(health.sharedDailyLimitUsd||1).toFixed(0)):'AI builds use the connected API balance. Running a tool is free.';
    document.querySelector('#build-ai-button').disabled=!!busy||quota||!!health?.error||health?.configured===false;
    document.querySelector('#build-ai-button').textContent=p.artifact?'Update tool':'Generate tool';
    document.querySelector('#cancel-ai-button').hidden=!busy;
    const issue=p.runtimeError||(pending?.status==='failed'?pending.error:null);
    document.querySelector('#repair-ai-button').hidden=!issue||(!p.artifact&&!pending?.repairable);
    document.querySelector('#repair-ai-button').disabled=!!busy||quota;
    document.querySelector('#check-ai-button').hidden=!pending||pending.status==='completed'||pending.status==='cancelled'||(busy&&polling.has(pending.id));
    document.querySelector('#description-input').placeholder=p.artifact?'What should change in this tool?':'Make a tip calculator with a bill amount, tip percentage, a people slider, and the amount each person pays.';
    const status=document.querySelector('#description-message');
    const labels={submitting:'Request saved. Sending it to OpenAI…',queued:'Queued with OpenAI. You can leave and return.',running:'Generating the interface and JavaScript…',completed:'Code generated. Preview checks run in Output.',cancelled:'Generation stopped. Your previous tool is unchanged.',failed:'Build needs attention.',uncertain:'Provider status could not be confirmed.'};
    status.textContent=pending?(pending.error||labels[pending.status]||''):'';
    status.className='ai-build-status '+(busy?'working':pending?.status==='completed'?'success':'');
    const messages=p.aiMessages||[];
    document.querySelector('#ai-conversation').innerHTML=messages.slice(-10).map(m=>'<div class="ai-message '+esc(m.role)+'"><span>'+ (m.role==='user'?'You':'Builder')+'</span><p>'+esc(m.text)+'</p>'+(m.costUsd!==undefined?'<small>Model usage $'+Number(m.costUsd).toFixed(4)+'</small>':'')+'</div>').join('');
    const versions=p.artifactVersions||[];
    document.querySelector('#ai-versions').innerHTML=versions.length?'<h4>Tool versions</h4>'+versions.map((v,i)=>'<button data-ai-version="'+esc(v.id)+'" '+(p.artifact?.buildId===v.id?'aria-current="true"':'')+'><span>'+esc(v.title)+'</span><small>'+new Date(v.at).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'})+(p.artifact?.buildId===v.id?' / current':'')+'</small></button>').join(''):'';
  }
  function accept(p,data){
    if(!p.pendingBuild||p.pendingBuild.id!==data.id)return;
    Object.assign(p.pendingBuild,{status:data.status,error:data.error||null,repairable:data.repairable});
    if(data.status==='completed'&&data.artifact&&!p.aiMessages?.some(m=>m.buildId===data.id&&m.role==='assistant')){
      p.aiMessages??=[];p.aiMessages.push({role:'assistant',text:data.artifact.summary,buildId:data.id,costUsd:data.costUsd});
      onBuild(p,data);
    }
    persist();if(p===getProject())render();
    if(!active.has(data.status)){clearTimeout(polling.get(data.id));polling.delete(data.id);refresh();}
  }
  async function poll(p,attempt=0){
    const pending=p.pendingBuild;if(!pending||!active.has(pending.status)){return;}
    const id=pending.id;
    try{
      const data=await request('/api/builds/'+id);accept(p,data);
      if(active.has(data.status)){polling.set(id,setTimeout(()=>poll(p),2500));if(p===getProject())render();}
    }catch(e){
      if(e.status===404&&pending.status==='submitting'&&pending.request){
        try{const recovered=await request('/api/builds',{method:'POST',body:JSON.stringify(pending.request)});accept(p,recovered);if(active.has(recovered.status))polling.set(id,setTimeout(()=>poll(p),2000));return;}catch{}
      }
      if(attempt<4){polling.set(id,setTimeout(()=>poll(p,attempt+1),3000));}
      else{polling.delete(id);pending.error=e.message+' Use Check saved build to resume checking; it does not create another request.';persist();if(p===getProject())render();}
    }
  }
  async function submit(repair=false){
    const p=getProject(),prompt=repair?(p.lastDescription||p.pendingBuild?.prompt||'Repair the existing browser tool and preserve its behavior.'):document.querySelector('#description-input').value.trim();
    if(p.pendingBuild&&active.has(p.pendingBuild.status)){toast('This project already has a saved build in progress.');return;}
    if(prompt.length<10||prompt.length>6000){toast('Describe your tool in 10 to 6,000 characters.');return;}
    if(health?.configured===false||health?.error){toast(health.error||'The provider is not configured.');refresh();return;}
    const id=crypto.randomUUID();
    const payload={id,projectId:p.id,prompt,base:p.artifact||null,...(repair?{repair:true,repairOf:p.pendingBuild?.id,error:p.runtimeError||p.pendingBuild?.error||'The tool failed its preview.'}:{})};
    if(!repair)p.lastDescription=prompt;
    p.pendingBuild={id,status:'submitting',prompt,createdAt:Date.now(),error:null,request:payload};
    p.aiMessages??=[];p.aiMessages.push({role:'user',text:repair?'Fix with AI: '+payload.error:prompt,buildId:id});
    persist();render();
    try{
      const body=JSON.stringify(payload);const data=await request('/api/builds',{method:'POST',body,keepalive:body.length<60000});
      accept(p,data);if(active.has(data.status)){polling.set(id,setTimeout(()=>poll(p),1500));render();}
      if(!repair){p.descriptionDraft='';if(p===getProject())document.querySelector('#description-input').value='';persist();}
    }catch(e){
      if(e.status&&e.status<500){p.pendingBuild.status='failed';p.pendingBuild.error=e.message;}
      else{p.pendingBuild.error='The request is saved. Checking its status without creating another build.';polling.set(id,setTimeout(()=>poll(p),2000));}
      persist();render();
    }
  }
  async function cancel(){
    const p=getProject(),id=p.pendingBuild?.id;if(!id)return;
    try{const data=await request('/api/builds/'+id+'/cancel',{method:'POST',body:'{}'});accept(p,data);if(active.has(data.status)&&!polling.has(id))polling.set(id,setTimeout(()=>poll(p),1500));}
    catch(e){toast(e.message);}render();
  }
  document.addEventListener('click',e=>{
    const action=e.target.closest('[data-action]')?.dataset.action;
    if(action==='build-ai')submit();
    if(action==='repair-ai')submit(true);
    if(action==='refresh-ai')refresh();
    if(action==='cancel-ai')cancel();
    if(action==='check-ai'){
      const p=getProject();
      if(p.pendingBuild&&!active.has(p.pendingBuild.status))request('/api/builds/'+p.pendingBuild.id+'/recheck',{method:'POST',body:'{}'}).then(data=>accept(p,data)).catch(e=>toast(e.message));
      else{p.pendingBuild.error=null;poll(p);render();}
    }
    if(e.target.closest('[data-ai-version]')){const id=e.target.closest('[data-ai-version]').dataset.aiVersion;const v=getProject().artifactVersions?.find(x=>x.id===id);if(v){onRestore(getProject(),v);render();}}
  });
  function resume(){const p=getProject();render();if(p.pendingBuild&&active.has(p.pendingBuild.status)&&!polling.has(p.pendingBuild.id)){polling.set(p.pendingBuild.id,setTimeout(()=>poll(p),300));}}
  return {render,resume,refresh};
}
