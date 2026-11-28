import {TYPES,NETWORKS,uid,makeNode,createTemplate,expression,planBudget,validateGraph,applyNode,readNetwork,compileGraph} from './engine.mjs';
import {artifactDocument,artifactSource,validateArtifact} from './artifact.mjs';
import {createAiBuilder} from './ai-builder.mjs';
import {storageKey} from './platform.mjs';

const $=s=>document.querySelector(s);
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const safeJSON=v=>JSON.stringify(v).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
const copy=v=>JSON.parse(JSON.stringify(v));
const number=(v,d=6)=>Number(v).toLocaleString('en-US',{maximumFractionDigits:d});
const time=v=>new Date(v).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit',second:'2-digit'});
const STORE=storageKey('nodecraft-rh-workspace-v1');
const icons={
 save:'<path d="M3 3h11l3 3v11H3zM6 3v5h8V3M6 17v-6h8v6"/>',
 import:'<path d="M10 13V3M6 7l4-4 4 4M3 12v5h14v-5"/>',
 'export-project':'<path d="M10 3v10M6 9l4 4 4-4M3 12v5h14v-5"/>',
 validate:'<path d="m4 10 4 4 8-9"/>',
 step:'<path d="m4 4 9 6-9 6V4ZM16 4v12"/>',
 stop:'<rect x="5" y="5" width="10" height="10"/>',
 'copy-code':'<rect x="7" y="7" width="10" height="10" rx="1"/><path d="M13 7V3H3v10h4"/>',
 'download-code':'<path d="M10 3v9M6 8l4 4 4-4M3 13v4h14v-4"/>',
 'mobile-preview':'<rect x="5" y="2" width="10" height="16" rx="1"/><path d="M9 15h2"/>',
 'close-modal':'<path d="m5 5 10 10M15 5 5 15"/>'
};
for(const [action,svg]of Object.entries(icons))document.querySelectorAll('[data-action="'+action+'"]').forEach(el=>el.innerHTML='<svg viewBox="0 0 20 20" aria-hidden="true">'+svg+'</svg>');
let store;
try{store=JSON.parse(localStorage.getItem(STORE));if(!store||store.version!==1||!Array.isArray(store.projects)||!store.projects.length)store=null;}catch{}
const firstWorkspaceVisit=!store;
if(!store){const first=createTemplate('blank');store={version:1,currentId:first.id,projects:[first],archived:[]};}
store.archived??=[];
let project=store.projects.find(p=>p.id===store.currentId)||store.projects[0];
let selected=project.nodes.find(n=>n.type==='budget')?.id||project.nodes[0].id;
let mode=project.ui?.mode||'describe',outputTab=project.result?'output':project.ui?.outputTab||'source',mobilePreview=false;
let pendingConnection=null,run=null,loopTimer=null,saveTimer=null,toastTimer=null,runGeneration=0,frameChannel='',codeFrame=null,codeDeadline=null;
let logs=[],completed=new Set(),activeNode=null,drag=null,sketchTool='pen',drawing=false;
let stroke=null;
let graphZoom=1;
let aiBuilder=null,artifactCodeTab='js',rpcCalls=[];
const usesArtifact=()=>!!project.artifact&&['describe','code'].includes(mode);
const currentSource=()=>usesArtifact()?artifactSource(project.artifact):compileGraph(project.nodes);
const narrowEditor=matchMedia('(max-width: 760px)');
function dockInspector(){
  const inspector=$('#inspector');
  if(narrowEditor.matches) $('.logic-pane').append(inspector);
  else $('#editor-panes').after(inspector);
}
function setGraphZoom(value){
  graphZoom=Math.max(.4,Math.min(1.5,value));
  $('#graph-canvas').style.zoom=graphZoom;
  $('#zoom-label').textContent=Math.round(graphZoom*100)+'%';
}
function fitGraph(){
  const canvas=$('#graph-canvas'),wrap=$('#canvas-wrap');
  if(!wrap.clientWidth)return;
  setGraphZoom(Math.min(1,(wrap.clientWidth-28)/parseFloat(canvas.style.width),(wrap.clientHeight-10)/parseFloat(canvas.style.height)));
  wrap.scrollTop=0;wrap.scrollLeft=0;
}
function arrangeGraph(){
  if(run)stopRun(false);
  project.nodes.forEach((n,i)=>{n.x=140;n.y=24+i*106;});
  renderGraph();fitGraph();saveSoon();toast('Blocks arranged. Your connections are unchanged.');
}
narrowEditor.addEventListener('change',()=>{dockInspector();requestAnimationFrame(fitGraph);});
dockInspector();

function toast(message){clearTimeout(toastTimer);$('#toast').textContent=message;$('#toast').classList.add('visible');toastTimer=setTimeout(()=>$('#toast').classList.remove('visible'),3200);}
function persist(explicit=false){
  project.updatedAt=Date.now();project.ui={mode,outputTab};store.currentId=project.id;
  try{localStorage.setItem(STORE,JSON.stringify(store));$('#save-status').textContent=(explicit?'Project saved':'Saved')+' at '+time(project.updatedAt);}
  catch{$('#save-status').textContent='Browser storage is full. Export this project to keep it.';if(explicit)toast('Storage is full. Export the project as JSON.');}
}
function saveSoon(){clearTimeout(saveTimer);$('#save-status').textContent='Saving changes...';saveTimer=setTimeout(()=>persist(),450);}
function dirty(){if(run)stopRun(false);project.resultStale=!!project.result;project.code=compileGraph(project.nodes);saveSoon();renderSource();renderSummary();}
function addLog(message,kind='info'){
  logs.push({message:String(message),kind,at:Date.now()});logs=logs.slice(-100);
  $('#console-count').textContent=logs.length?'('+logs.length+')':'';
  $('#console-log').innerHTML=logs.map(x=>'<div class="log-entry log-'+esc(x.kind)+'"><span class="log-time">'+time(x.at)+'</span><span>'+esc(x.message)+'</span></div>').join('');
  $('#console-log').scrollTop=$('#console-log').scrollHeight;
}
function clearValidation(){$('#validation-panel').hidden=true;}
function checkGraph(show=true){
  const report=validateGraph(project.nodes);
  if(show){
    const panel=$('#validation-panel');panel.hidden=false;panel.classList.toggle('success',!report.errors.length);
    panel.innerHTML=report.errors.length?report.errors.map(e=>'<p>'+esc(e)+'</p>').join(''):'<p>Graph is ready. '+(report.warnings.length?esc(report.warnings.join(' ')):'Every connected path reaches End.')+'</p>';
  }
  return report.errors.length===0;
}
function renderSummary(){
  $('#graph-kind').textContent=usesArtifact()?'Tool':'Graph';
  $('.language-label').textContent=usesArtifact()?'HTML / CSS / JS':'JavaScript';
  const downloadButton=$('[data-action="download-code"]');downloadButton.setAttribute('aria-label',usesArtifact()?'Download tool HTML':'Download JavaScript');downloadButton.title=downloadButton.getAttribute('aria-label');
  $('#graph-summary').textContent=usesArtifact()?'AI generated':project.nodes.length+' blocks / '+project.nodes.filter(n=>n.next).length+' links';
  $('#source-summary').textContent=currentSource().split('\n').length+' lines';
  $('#runtime-summary').textContent=usesArtifact()?'isolated preview':mode==='code'?'worker sandbox':'browser';
  $('#execution-status').textContent=run?.error?'Needs a fix':run?(run.paused?'Paused':run.kind==='artifact'?'Tool running':'Running'):activeNode===null&&completed.size?'Completed':'Ready';
  $('#run-button').disabled=!!run&&!run.paused&&run.kind!=='artifact';
  $('#run-button').innerHTML='<span class="run-triangle" aria-hidden="true"></span>'+(run?.paused?'Resume':usesArtifact()?'Run tool':mode==='code'?'Run code':'Run');
  $('#pause-button').hidden=!run||run.kind!=='graph'||run.paused;
  $('#pause-button').textContent=run?.paused?'Resume':'Pause';
  $('#step-button').disabled=mode==='code'||mode==='describe'||!!run&&!run.paused;
  $('#stop-button').disabled=!run;
}
function nodeDetail(n){
  const p=n.params||{};
  if(n.type==='budget')return number(p.budget)+' ETH / '+p.runs+' runs / '+p.hours+' h';
  if(n.type==='input')return p.key+' = '+p.value;
  if(n.type==='calculate')return p.key+' = '+p.expression;
  if(n.type==='condition')return p.expression;
  if(n.type==='repeat')return p.count+' times: '+p.expression;
  if(n.type==='network')return NETWORKS[p.network]?.name||'Choose a network';
  if(n.type==='output')return p.view==='auto'?'Show the latest result':p.view+' preview';
  if(n.type==='schedule')return 'Allocate the budget / include gas + fee';
  return n.type==='start'?'When you press Run':'Your tool is ready';
}
function renderGraph(){
  const canvas=$('#graph-canvas');
  const minX=project.nodes.length?Math.min(...project.nodes.map(n=>n.x)):0;
  canvas.style.width=Math.max(290,...project.nodes.map(n=>n.x-minX+276))+'px';
  canvas.style.height=Math.max(550,...project.nodes.map(n=>n.y+94))+'px';
  $('#nodes').style.transform=$('#connections').style.transform='translateX('+(24-minX)+'px)';
  $('#nodes').innerHTML=project.nodes.map(n=>'<div class="node '+(n.id===selected?'selected ':'')+(n.id===activeNode?'executing ':'')+(completed.has(n.id)?'completed ':'')+'" data-node-id="'+esc(n.id)+'" data-node-select="'+esc(n.id)+'" role="button" tabindex="0" aria-label="Select '+esc(n.name)+'" style="left:'+n.x+'px;top:'+n.y+'px">'+
    (n.type!=='start'?'<button class="port in" data-port="in" data-id="'+esc(n.id)+'" aria-label="Connect to '+esc(n.name)+'" title="Connect to this block"></button>':'')+
    '<div class="node-head" data-drag="'+esc(n.id)+'"><span class="node-dot"></span>'+esc(TYPES[n.type].label)+'</div><div class="node-body"><div class="node-name">'+esc(n.name)+'</div><div class="node-detail">'+esc(nodeDetail(n))+'</div></div>'+
    (n.type!=='end'?'<button class="port out '+(pendingConnection?.from===n.id&&pendingConnection.branch==='next'?'pending':'')+'" data-port="out" data-branch="next" data-id="'+esc(n.id)+'" aria-label="Connect from '+esc(n.name)+'" title="Choose a destination block"></button>':'')+
    (n.type==='condition'?'<button class="port out false '+(pendingConnection?.from===n.id&&pendingConnection.branch==='otherwise'?'pending':'')+'" data-port="out" data-branch="otherwise" data-id="'+esc(n.id)+'" aria-label="Connect false path from '+esc(n.name)+'" title="Connect the false path"></button><span class="branch-note">true / false</span>':'')+'</div>').join('');
  renderConnections();
  $('#canvas-help').textContent=pendingConnection?'Choose an input port. Escape cancels.':'Select to edit · drag to move';
}
function renderConnections(){
  const path=[];
  for(const n of project.nodes)for(const branch of ['next','otherwise']){
    if(branch==='otherwise'&&n.type!=='condition')continue;
    const dest=project.nodes.find(x=>x.id===n[branch]);if(!dest||n.type==='end')continue;
    const height=$('[data-node-id="'+n.id+'"]')?.offsetHeight||100;
    const x1=n.x+(branch==='otherwise'?182:114),y1=n.y+height,x2=dest.x+114,y2=dest.y;
    const bend=Math.max(36,Math.abs(y2-y1)*.45);
    path.push('<path class="'+(activeNode===n.id?'active-edge':'')+'" d="M '+x1+' '+y1+' C '+x1+' '+(y1+bend)+', '+x2+' '+(y2-bend)+', '+x2+' '+y2+'"/>');
  }
  $('#connections').innerHTML=path.join('');
}
function renderBlocks(){
  $('#block-list').innerHTML=project.nodes.map(n=>'<div class="block-row '+(n.id===selected?'selected':'')+'"><span class="block-type-icon">'+esc(TYPES[n.type].symbol)+'</span><button data-node-select="'+esc(n.id)+'"><strong>'+esc(n.name)+'</strong><small>'+esc(nodeDetail(n))+'</small></button><button class="icon-button" data-action="select-block" data-id="'+esc(n.id)+'" aria-label="Edit '+esc(n.name)+'"><svg viewBox="0 0 20 20"><path d="m4 13 9-9 3 3-9 9-4 1z"/></svg></button></div>').join('');
}
const fields={
  budget:[['budget','Total ETH budget','number'],['runs','Number of runs','number'],['hours','Duration (hours)','number'],['feeBps','Scenario fee (bps)','number'],['gasPerRun','Gas per run (ETH)','number'],['ethUsd','Scenario ETH price (USD)','number']],
  input:[['key','Variable name','text'],['value','Value','number']],
  calculate:[['key','Store result as','text'],['expression','Expression','text']],
  condition:[['expression','Condition expression','text']],
  repeat:[['key','Variable to update','text'],['count','Repeat count','number'],['expression','Expression per repeat','text']],
  network:[['network','Network','select',['mainnet','testnet']]],
  output:[['view','Preview type','select',['auto','plan','counter','network','value']],['key','Variable to show','text']]
};
function renderInspector(){
  const n=project.nodes.find(x=>x.id===selected);$('#inspector').hidden=['sketch','describe','code'].includes(mode);
  if(!n){$('#inspector').innerHTML='<p class="inspector-note">Select a block to edit its settings.</p>';return;}
  const controls=[['name','Block name','text'],...(fields[n.type]||[])].map(([key,label,type,options])=>{
    const value=key==='name'?n.name:n.params[key];
    const control=type==='select'?'<select data-param="'+key+'" aria-label="'+label+'">'+options.map(v=>'<option value="'+v+'" '+(v===value?'selected':'')+'>'+esc(v==='mainnet'?'Mainnet / 4663':v==='testnet'?'Testnet / 46630':v==='auto'?'Automatic':v.charAt(0).toUpperCase()+v.slice(1))+'</option>').join('')+'</select>':'<input data-param="'+key+'" aria-label="'+label+'" value="'+esc(value)+'" type="'+type+'" '+(type==='number'?'step="any"':'maxlength="'+(key==='expression'?220:70)+'"')+'>';
    return '<label class="'+(key==='name'||key==='expression'?'full-width':'')+'">'+label+control+'</label>';
  });
  const linkSelect=branch=>'<label>'+ (branch==='otherwise'?'If false':'Next block')+'<select data-link="'+branch+'" aria-label="'+(branch==='otherwise'?'If false':'Next block')+'"><option value="">Not connected</option>'+project.nodes.filter(x=>x.id!==n.id&&x.type!=='start').map(x=>'<option value="'+x.id+'" '+(n[branch]===x.id?'selected':'')+'>'+esc(x.name)+'</option>').join('')+'</select></label>';
  if(n.type!=='end')controls.push(linkSelect('next'));
  if(n.type==='condition')controls.push(linkSelect('otherwise'));
  const notes={budget:'The ETH budget includes the scenario fee and gas allowance. The USD price is an editable example, not a market quote.',network:'Only chain ID, latest block and gas price are read. No wallet is connected. Public RPC may be rate-limited.',schedule:'Uses budget, runs, hours, feeBps, gasPerRun and ethUsd from an earlier Budget input.',repeat:'The loop starts at zero if its variable does not exist. Expressions use the updated value each time.',calculate:'Try value * 2, budget / runs, or (value + 5) / 2. Expressions do not execute JavaScript.'};
  $('#inspector').innerHTML='<div class="inspector-title"><h3>'+esc(TYPES[n.type].label)+'</h3><button class="text-button" data-action="delete-block">Remove block</button></div><div class="inspector-fields">'+controls.join('')+'</div>'+(notes[n.type]?'<p class="inspector-note">'+notes[n.type]+'</p>':'');
}
function renderSource(){
  const code=currentSource();
  $('#source-code').innerHTML=code.split('\n').map((line,i)=>'<span class="code-line '+(line.trim().startsWith('//')?'code-comment':'')+'"><span class="line-number">'+(i+1)+'</span>'+esc(line)+'</span>').join('');
}
function setMode(value){
  if(!['diagram','blocks','sketch','describe','code'].includes(value))return;
  mode=value;document.querySelectorAll('[data-mode]').forEach(b=>{const selected=b.dataset.mode===mode;b.setAttribute('aria-selected',String(selected));b.tabIndex=selected?0:-1;});
  const guidance=$('#mode-guidance');if(guidance)guidance.textContent={describe:'Describe the inputs and result you want. Generate a first version when you’re ready.',diagram:'Connect your blocks, select one to edit, then Run or step through the logic.',blocks:'Edit the same graph as a list. Each block passes its result to the next.',sketch:'Sketch your layout or logic as notes. You can keep the drawing as a PNG.',code:'Edit the source directly, then Run to try your changes.'}[mode];
  document.querySelectorAll('.mode-view').forEach(el=>el.hidden=el.id!==mode+'-view');
  if(mode==='code')renderCodeEditor();
  renderSource();aiBuilder?.resume();
  renderInspector();renderSummary();if(mode==='sketch')drawSketch();saveSoon();
  if(mode==='diagram')requestAnimationFrame(fitGraph);
}
function setOutput(value){
  outputTab=value;document.querySelectorAll('[data-output-tab]').forEach(b=>b.setAttribute('aria-selected',String(b.dataset.outputTab===value)));
  ['source','output','console'].forEach(x=>$('#'+x+'-view').hidden=x!==value);
  if(value==='output')renderOutput();saveSoon();
}
function renderAll(){
  $('#project-name').value=project.name;
  $('#description-input').value=project.descriptionDraft||'';
  $('#result-footer-text').textContent=project.resultAt?'Result from '+time(project.resultAt):'Build locally. Keep the code.';
  renderGraph();renderBlocks();renderInspector();renderSource();setMode(mode);setOutput(outputTab);renderSummary();
}
function outputDocument(result){
  const css='*{box-sizing:border-box}body{margin:0;padding:27px;font:14px/1.65 system-ui,sans-serif;color:#27323f;background:white}h1{font:30px/1.15 Georgia,serif;margin:8px 0 16px}h2{font-size:16px;margin:20px 0 8px}p{color:#7a8598;margin:7px 0}.tag{font:10px ui-monospace,monospace;color:#3454e8;border:1px solid #dfe5f8;padding:4px 7px;display:inline-block}.heroValue{font:53px/1.15 Georgia,serif;letter-spacing:-2px;margin:26px 0 6px}.heroValue small{font:15px system-ui;letter-spacing:0;color:#738098}.sub{font:11px ui-monospace;color:#8390a5}.stats{display:grid;grid-template-columns:1fr 1fr;border:1px solid #e0e6f1;margin:22px 0}.stats>div{padding:13px 16px;border:1px solid #eef1f7;font-size:13px}.stats b{display:block;font-weight:500;color:#2943a8;font-size:16px}.stats span{font-size:10px;color:#8992a4}table{width:100%;border-collapse:collapse;font:11px ui-monospace,monospace;margin-top:12px}th{text-align:left;color:#8d96ab;font-weight:400}td,th{padding:9px 6px;border-bottom:1px solid #e7ebf5}.note{font-size:11px;color:#8b95a8;margin-top:20px}button{cursor:pointer;border:1px solid #cbd4f0;background:#2546e8;color:white;padding:10px 18px;border-radius:3px;font-size:13px;min-height:38px}button.secondary{background:white;color:#3454e8;margin-left:8px}pre{white-space:pre-wrap;word-break:break-word;font:12px/1.7 ui-monospace;color:#405175;background:#f7f9fe;border:1px solid #e4e9f5;padding:15px}.mark{display:flex;align-items:center;gap:8px;font:12px ui-monospace;color:#637295}.mark i{background:#c7f46b;color:#31442c;font:11px system-ui;font-style:normal;padding:1px 5px}.counter{font:110px/1 Georgia,serif;color:#2546e8;letter-spacing:-4px;margin:32px 0}.empty{padding:45px 6px;text-align:center}.empty svg{width:96px;height:96px;margin:15px 0;color:#b7c7ff;stroke:currentColor;fill:none;stroke-width:1.3}.empty h1{font-size:29px}.empty p{max-width:230px;margin:10px auto 20px}.row{display:flex;justify-content:space-between;gap:15px;border-bottom:1px solid #e5eaf4;padding:12px 0;font-size:13px}.row span{color:#8590a5}.endpoint{font:10px ui-monospace;overflow-wrap:anywhere}.read-source{font:11px ui-monospace;color:#8391a6;margin-top:18px}.full-schedule[hidden]{display:none}a{color:#2546e8}';
  let body='',script='';
  if(!result)body='<div class="empty"><svg viewBox="0 0 100 100"><rect x="33" y="6" width="34" height="22" rx="3"/><path d="M50 28v17M20 45h60M20 45v15M80 45v15"/><rect x="5" y="60" width="30" height="25" rx="3"/><rect x="65" y="60" width="30" height="25" rx="3"/></svg><h1>An idea, ready to run.</h1><p>Your blocks become a small working tool right here.</p><span class="tag">Press Run to bring it to life</span></div>';
  else if(result.type==='plan'){
    const p=result.data;
    const rows=p.schedule.map((r,i)=>'<tr '+(i>=5?'class="full-schedule" hidden':'')+'><td>'+r.run+'</td><td>+'+number(r.offsetMinutes,1)+' min</td><td>'+number(r.amount,8)+' ETH</td></tr>').join('');
    body='<div class="mark"><i>R</i>Robinhood Chain / scenario</div><h1>Your idea has a budget.</h1><div class="heroValue">'+number(p.budget,6)+' <small>ETH total</small></div><p class="sub">Every run, fee and gas allowance stays inside this cap.</p><div class="stats"><div><b>'+p.runs+' runs</b><span>Over '+p.hours+' hours</span></div><div><b>'+number(p.perRun,8)+' ETH</b><span>Available per run</span></div><div><b>'+number(p.fees,8)+' ETH</b><span>Scenario fee / '+p.feeBps+' bps</span></div><div><b>'+number(p.gas,8)+' ETH</b><span>Total gas allowance</span></div></div><h2>The run schedule</h2><table><thead><tr><th>Run</th><th>Starts</th><th>Task budget</th></tr></thead><tbody>'+rows+'</tbody></table>'+(p.runs>5?'<button id="expand" class="secondary" style="margin:15px 0 0">Show all '+p.runs+' runs</button>':'')+'<p class="note">Scenario only. ETH price: $'+number(p.ethUsd,2)+'; total equivalent $'+number(p.usd,2)+'. No funds reserved or sent. Execution and market prices are not simulated as real transactions.</p>';
    script="document.getElementById('expand')?.addEventListener('click',function(){const hidden=this.dataset.open!=='yes';document.querySelectorAll('.full-schedule').forEach(r=>r.hidden=!hidden);this.dataset.open=hidden?'yes':'no';this.textContent=hidden?'Show fewer runs':'Show all "+p.runs+" runs';});";
  }else if(result.type==='counter'){
    const count=Number(result.data.count)||0,step=Number(result.data.step)||1;
    body='<span class="tag">Your first working tool</span><h1>A little progress.</h1><p>One click. One small change.</p><div id="count" class="counter">'+number(count,4)+'</div><button id="increment">Add '+number(step,4)+'</button><button id="counter-reset" class="secondary">Reset</button><p class="note">This preview is interactive. Its value is saved with your project.</p>';
    script='let count='+count+',initial='+count+',step='+step+';function show(){document.getElementById("count").textContent=String(Math.round(count*1e8)/1e8);parent.postMessage({channel:'+safeJSON(frameChannel)+',kind:"counter",count:count},"*");}document.getElementById("increment").onclick=()=>{count=Math.max(-1e9,Math.min(1e9,count+step));show();};document.getElementById("counter-reset").onclick=()=>{count=initial;show();};';
  }else if(result.type==='network'){
    const n=result.data;
    body='<div class="mark"><i>R</i>RH network snapshot</div><h1>'+esc(n.name)+'</h1><div class="heroValue">'+number(n.blockNumber,0)+'</div><p class="sub">Block at the time of this read</p><div class="row"><span>Chain ID</span><strong>'+n.chainId+'</strong></div><div class="row"><span>Native gas token</span><strong>ETH</strong></div><div class="row"><span>Gas price</span><strong>'+number(n.gasGwei,6)+' gwei</strong></div><div class="row"><span>Read at</span><strong>'+esc(time(n.checkedAt))+'</strong></div><h2>Public endpoint</h2><p class="endpoint">'+esc(n.rpc)+'</p><p class="read-source">Saved read, not a live stream. Run again for a new read.</p><p class="note">Only eth_chainId, eth_blockNumber and eth_gasPrice were requested. Nothing signed or sent. Public endpoints may be rate-limited.</p>';
  }else{
    const v=result.data?.value??result.data;
    const rendered=typeof v==='object'?JSON.stringify(v,null,2):String(v??'Code completed');
    body='<span class="tag">JavaScript result</span><h1>Here is what you made.</h1><pre>'+esc(rendered)+'</pre><p class="note">A local result from your browser sandbox.</p>';
  }
  const accentCss='body{padding:24px;font-size:16px}button{background:#c3f53c;color:#263716;border-color:#a5cd3b;font-size:14px;border-radius:4px}button.secondary{color:#435e21;border-color:#b7cf8b;background:#f6fbe9}.mark i{background:#c3f53c}.stats{border-radius:4px}.stats span,.note{font-size:12px}table{font-size:12px}@media(max-width:380px){body{padding:18px}h1{font-size:27px}.stats>div{padding:11px 10px}.stats b{font-size:14px}.heroValue{font-size:46px}.counter{font-size:90px}}';
  const darkCss='html[data-nodra-theme=dark] body{background:#111c30;color:#e9eef9}html[data-nodra-theme=dark] :is(p,.note,.sub,.row span,.read-source){color:#a2b3cf}html[data-nodra-theme=dark] :is(.stats b,.counter,a){color:#9bb4ff}html[data-nodra-theme=dark] :is(td,th,.stats,.stats>div,.row){border-color:#354665}html[data-nodra-theme=dark] pre{background:#0c1424;color:#d5e2ff;border-color:#354665}';
  const themeCode='addEventListener("message",e=>{if(e.source===parent&&e.data?.channel==='+safeJSON(frameChannel)+'&&e.data?.kind==="theme-update")document.documentElement.dataset.nodraTheme=e.data.theme;});';
  return '<!doctype html><html lang="en" data-nodra-theme="'+(document.documentElement.dataset.theme||'light')+'"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; script-src \'unsafe-inline\'; connect-src \'none\'; img-src data:"><style>'+css+accentCss+darkCss+'</style></head><body>'+body+'<script>'+script+themeCode+'</script></body></html>';
}
function renderOutput(){
  frameChannel=uid();
  const previous=$('#result-frame'),frame=previous.cloneNode(false);
  const isTool=project.result?.type==='artifact';
  frame.setAttribute('sandbox',isTool?'allow-scripts allow-forms allow-downloads':'allow-scripts');
  frame.dataset.artifact=String(isTool);
  try{frame.srcdoc=isTool?artifactDocument(project.result.data,project.artifactState||{},frameChannel):outputDocument(project.result);}
  catch(error){addLog(error.message,'error');frame.srcdoc=outputDocument({type:'value',data:{value:'This tool needs a correction: '+error.message}});}
  previous.replaceWith(frame);
  if(isTool&&!run){run={kind:'artifact',paused:false};renderSummary();}
  $('#iframe-shell').classList.toggle('mobile',mobilePreview);
  $('#output-context').textContent=isTool?'AI-generated tool / local preview / no model calls when using it':project.result?(project.resultStale?'Previous result. Run the changed graph to update.':'Saved result from '+time(project.resultAt||project.updatedAt)+'. No automatic reruns.'):'Your result appears here after a run.';
}
function stopRun(announce=true){
  clearTimeout(loopTimer);clearTimeout(codeDeadline);runGeneration++;
  if(run?.kind==='artifact'){const frame=$('#result-frame'),blank=frame.cloneNode(false);blank.dataset.artifact='false';blank.srcdoc=outputDocument(null);frame.replaceWith(blank);}
  run?.controller?.abort();run=null;activeNode=null;codeFrame?.remove();codeFrame=null;
  if(announce){addLog('Stopped. No further blocks will run.','info');$('#execution-status').textContent='Stopped';toast('Execution stopped');}
  renderGraph();renderSummary();if(announce)$('#execution-status').textContent='Stopped';
}
function renderCodeEditor(){
  const tool=!!project.artifact;
  $('#artifact-code-tabs').hidden=!tool;$('#graph-code-button').hidden=tool;
  $('#code-context').textContent=tool?'Your tool source':'JavaScript sandbox';
  $('#code-editor').setAttribute('aria-label',tool?artifactCodeTab.toUpperCase()+' source':'JavaScript code');
  $('#code-editor').value=tool?project.artifact[artifactCodeTab]:project.code||compileGraph(project.nodes);
  document.querySelectorAll('[data-artifact-code]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.artifactCode===artifactCodeTab)));
  $('#code-note').textContent=tool?'Edit HTML, CSS or JavaScript, then Run tool. AI changes happen only when you submit a new description.':'Code runs in a network-disabled worker with a 2-second limit. Use Diagram for trusted RH network reads.';
}
function runArtifact(){
  if(!project.artifact){toast('Describe a tool and press Generate tool first.');setMode('describe');return;}
  try{validateArtifact(project.artifact);}catch(e){project.runtimeError=e.message;persist();aiBuilder?.render();toast(e.message);setMode('describe');return;}
  stopRun(false);clearValidation();project.result={type:'artifact',data:copy(project.artifact)};project.resultStale=false;project.resultAt=Date.now();
  run={kind:'artifact',paused:false};setOutput('output');renderSummary();persist();
}
function receiveBuild(p,data){
  p.runtimeError=null;
  p.artifactVersions??=[];
  const state=p.artifact?copy(p.artifactState||{}):{};
  if(p.artifact){const previous=p.artifactVersions.find(v=>v.id===p.artifact.buildId);if(previous)previous.state=copy(p.artifactState||{});}
  p.artifact={...data.artifact,buildId:data.id};p.artifactState=state;p.name=data.artifact.title;
  p.artifactVersions.unshift({id:data.id,title:data.artifact.title,at:Date.now(),artifact:copy(p.artifact),state:copy(state),costUsd:data.costUsd});p.artifactVersions=p.artifactVersions.slice(0,8);
  p.history??=[];p.history.unshift({id:uid(),at:Date.now(),kind:'ai',name:p.name,result:{type:'artifact',data:copy(p.artifact)}});p.history=p.history.slice(0,10);
  p.result={type:'artifact',data:copy(p.artifact)};p.resultAt=Date.now();p.resultStale=false;
  if(p===project){stopRun(false);mode='describe';outputTab='output';renderAll();toast('Code generated. Checking the preview in Output.');}
  else toast('Finished building '+p.name+'. Open it in My projects.');
}
function restoreArtifact(p,version){
  p.artifact=copy(version.artifact);p.artifactState=copy(version.state||{});p.result={type:'artifact',data:copy(p.artifact)};p.resultAt=version.at;p.resultStale=false;
  if(p===project){stopRun(false);mode='describe';renderAll();setOutput('output');persist();}
}
function finishRun(){
  const output=run.ctx.output||{type:'value',data:{value:Object.fromEntries(Object.entries(run.ctx).filter(([k])=>k!=='output'))}};
  project.result=copy(output);project.resultStale=false;project.resultAt=Date.now();
  project.history.unshift({id:uid(),at:project.resultAt,kind:'graph',name:project.name,result:copy(output),blocks:run.steps});
  project.history=project.history.slice(0,10);run=null;activeNode=null;
  addLog('Completed. '+completed.size+' blocks ran successfully.','success');
  $('#result-footer-text').textContent='Completed at '+time(project.resultAt);
  setOutput('output');renderGraph();renderSummary();persist();
}
async function nextStep(generation=runGeneration){
  if(!run||run.kind!=='graph'||generation!==runGeneration||run.busy)return;
  run.busy=true;
  const current=project.nodes.find(n=>n.id===run.current);
  if(!current){failRun(new Error('The next block is missing. Connect the path before running.'));return;}
  if(run.steps++>100){failRun(new Error('Execution limit reached. Check the graph.'));return;}
  activeNode=current.id;renderGraph();renderSummary();
  try{
    if(current.type==='network'){
      addLog('Reading '+NETWORKS[current.params.network].name+' through the public RPC...');
      const data=await readNetwork(current.params.network,run.controller.signal);
      if(generation!==runGeneration||!run)return;
      run.ctx.network=data;addLog('Verified chain '+data.chainId+' / block '+data.blockNumber+'.','success');
    }
    const next=applyNode(current,run.ctx);
    addLog(current.name+(current.type==='condition'?' / '+(next===current.next?'true path':'false path'):''));
    completed.add(current.id);run.current=next;run.busy=false;
    if(current.type==='end'||!next){finishRun();return;}
    renderGraph();
    if(!run.paused)loopTimer=setTimeout(()=>nextStep(generation),420);
  }catch(e){if(generation===runGeneration&&run)failRun(e);}
}
function failRun(error){
  const message=error?.message||String(error);stopRun(false);addLog(message,'error');
  $('#execution-status').textContent='Needs attention';setOutput('console');
  const panel=$('#validation-panel');panel.hidden=false;panel.classList.remove('success');panel.textContent=message;
  toast('Run stopped. Check the highlighted message.');
}
function startGraph(step=false){
  if(run?.kind==='graph'){
    if(step){run.paused=true;clearTimeout(loopTimer);nextStep();return;}
    if(run.paused){run.paused=false;renderSummary();nextStep();return;}
  }
  stopRun(false);if(!checkGraph(true)){setOutput('console');addLog('The graph needs a correction before it can run.','error');return;}
  clearValidation();completed=new Set();logs=[];$('#console-log').innerHTML='';runGeneration++;
  run={kind:'graph',ctx:{},current:project.nodes.find(n=>n.type==='start').id,steps:0,paused:step,controller:new AbortController()};
  project.resultStale=!!project.result;setOutput('console');addLog('Starting "'+project.name+'".');
  nextStep();
}
function runCode(){
  stopRun(false);const code=$('#code-editor').value;
  if(!code.trim()){toast('Write some JavaScript first.');return;}
  if(code.length>40000){toast('Keep sandbox code under 40,000 characters.');return;}
  project.code=code;persist();logs=[];$('#console-log').innerHTML='';setOutput('console');run={kind:'code',paused:false};runGeneration++;
  const channel=uid(),generation=runGeneration;run.channel=channel;renderSummary();addLog('Starting the network-disabled JavaScript worker.');
  const workerSource='const send=(kind,value)=>{let text;try{text=JSON.stringify(value);if(text&&text.length>50000)text=text.slice(0,50000)+"...";}catch{text=String(value);}postMessage({kind,value:text});};console.log=(...v)=>send("log",v);console.error=(...v)=>send("log",v);onmessage=async(e)=>{try{const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;const value=await new AsyncFunction(e.data+"\\n;return typeof result!==\\"undefined\\"?result:undefined;")();send("result",value??"Code completed");}catch(error){send("error",error.message);}};';
  const runner='const channel='+safeJSON(channel)+';const worker=new Worker(URL.createObjectURL(new Blob(['+safeJSON(workerSource)+'],{type:"text/javascript"})));worker.onmessage=e=>parent.postMessage({channel,...e.data},"*");worker.onerror=e=>parent.postMessage({channel,kind:"error",value:JSON.stringify(e.message)},"*");setTimeout(()=>{worker.terminate();parent.postMessage({channel,kind:"timeout"},"*");},2000);worker.postMessage('+safeJSON(code)+');';
  codeFrame=document.createElement('iframe');codeFrame.hidden=true;codeFrame.sandbox='allow-scripts';codeFrame.title='Isolated code runner';
  codeFrame.srcdoc='<meta http-equiv="Content-Security-Policy" content="default-src \'none\';script-src \'unsafe-inline\' \'unsafe-eval\' blob:;worker-src blob:;connect-src \'none\'"><script>'+runner+'</script>';
  document.body.append(codeFrame);
  codeDeadline=setTimeout(()=>{if(run&&generation===runGeneration)failRun(new Error('The sandbox reached its 2-second limit. Shorten the code or stop an infinite loop.'));},2800);
}
window.addEventListener('nodra-theme-change',()=>{$('#result-frame').contentWindow?.postMessage({channel:frameChannel,kind:'theme-update',theme:document.documentElement.dataset.theme||'light'},'*');});
window.addEventListener('message',event=>{
  const d=event.data;
  if(!d||typeof d!=='object')return;
  if(event.source===$('#result-frame').contentWindow&&d.channel===frameChannel&&project.result?.type==='artifact'){
    if(d.kind==='tool-state')try{const text=JSON.stringify(d.value);if(text.length<=100000){project.artifactState=JSON.parse(text);const version=project.artifactVersions?.find(v=>v.id===project.artifact?.buildId);if(version)version.state=copy(project.artifactState);saveSoon();}}catch{}
    if(d.kind==='tool-ready'&&!run?.error){$('#execution-status').textContent='Tool ready';$('#result-footer-text').textContent='Local tool / changes save in this browser';}
    if(d.kind==='tool-error'){if(run)run.error=true;project.runtimeError=String(d.message).slice(0,700);try{sessionStorage.setItem('nodra-last-error',project.runtimeError);}catch{}persist();aiBuilder?.render();addLog(project.runtimeError,'error');const panel=$('#validation-panel');panel.hidden=false;panel.classList.remove('success');panel.textContent='Tool error: '+project.runtimeError+'. Use Fix with AI in Describe, or edit the source.';$('#execution-status').textContent='Needs a fix';}
    if(d.kind==='tool-log')addLog(String(d.message).slice(0,2000));
    if(d.kind==='tool-rpc'&&typeof d.id==='string'&&['mainnet','testnet'].includes(d.network)){
      const target=event.source,channel=frameChannel,id=d.id;rpcCalls=rpcCalls.filter(t=>Date.now()-t<5000);
      if(rpcCalls.length>=3){target.postMessage({channel,kind:'tool-rpc-result',id,error:'Wait a few seconds before another network read.'},'*');return;}
      rpcCalls.push(Date.now());readNetwork(d.network).then(value=>target.postMessage({channel,kind:'tool-rpc-result',id,value},'*')).catch(error=>target.postMessage({channel,kind:'tool-rpc-result',id,error:error.message},'*'));
    }
    return;
  }
  if(event.source===$('#result-frame').contentWindow&&d.channel===frameChannel&&d.kind==='counter'&&project.result?.type==='counter'){
    if(typeof d.count==='number'&&Number.isFinite(d.count)&&Math.abs(d.count)<=1e9){project.result.data.count=d.count;saveSoon();}return;
  }
  if(!run||run.kind!=='code'||!codeFrame||event.source!==codeFrame.contentWindow||d.channel!==run.channel)return;
  let value;try{value=JSON.parse(d.value);}catch{value=d.value;}
  if(d.kind==='log'){addLog(Array.isArray(value)?value.map(v=>typeof v==='object'?JSON.stringify(v):String(v)).join(' '):String(value));return;}
  if(d.kind==='error'){failRun(new Error(String(value)));return;}
  if(d.kind==='timeout'){failRun(new Error('The sandbox reached its 2-second limit. Shorten the code or stop an infinite loop.'));return;}
  if(d.kind==='result'){
    stopRun(false);project.result={type:'value',data:{value}};project.resultStale=false;project.resultAt=Date.now();
    project.history.unshift({id:uid(),at:Date.now(),kind:'code',name:project.name,result:copy(project.result)});project.history=project.history.slice(0,10);
    addLog('Code completed.','success');$('#execution-status').textContent='Completed';setOutput('output');persist();
  }
});
function showModal(title,html){$('#modal-title').textContent=title;$('#modal-content').innerHTML=html;if(!$('#modal').open)$('#modal').showModal();}
function closeModal(){$('#modal').close();}
function openTemplates(){
  const entries=[
    ['budget','ETH budget planner','20 runs, a four-hour window and a hard ETH cap. Change the inputs and inspect the math.','Scenario / calculations','0.2'],
    ['network','Read the RH network','Read chain ID, latest block and gas price from the official public endpoint.','Public RPC / read only','R'],
    ['counter','Your first counter','Connect an input and a calculation to an interactive little app.','Browser / interactive','+1']
  ];
  showModal('A little place to start.',entries.map(([id,name,description,tag,symbol])=>'<article class="template-card"><div class="template-art">'+symbol+'</div><div><h3>'+name+'</h3><p>'+description+'</p><small>'+tag+'</small></div><button class="button" data-action="load-template" data-template="'+id+'">Use template</button></article>').join(''));
}
function openProjects(){
  const list=store.projects.map(p=>'<div class="project-card"><span class="block-type-icon">◇</span><button class="project-open" data-action="open-project" data-id="'+p.id+'"><h3>'+esc(p.name)+'</h3><p>'+p.nodes.length+' blocks / '+esc(new Date(p.updatedAt).toLocaleDateString('en-GB'))+' '+time(p.updatedAt)+(p.id===project.id?' / open now':'')+'</p></button><button class="delete-project" data-action="archive-project" data-id="'+p.id+'">Archive</button></div>').join('');
  const archived=store.archived.length?'<h3>Recently archived</h3>'+store.archived.map(p=>'<div class="project-card"><span>'+esc(p.name)+'</span><button class="text-button" data-action="restore-project" data-id="'+p.id+'">Restore</button></div>').join(''):'';
  showModal('Your saved ideas',list+'<p class="inspector-note">Projects stay in this browser. Export JSON to move a project to another device.</p>'+archived+'<button class="button primary" data-action="new" style="margin-top:20px">New project</button>');
}
function newProject(kind){
  stopRun(false);persist();
  if(store.projects.length>=12){toast('Keep up to 12 open projects. Archive a project first.');return false;}
  project=createTemplate(kind);store.projects.unshift(project);store.currentId=project.id;selected=project.nodes[1]?.id;completed=new Set();activeNode=null;logs=[];mode=kind==='blank'?'describe':'diagram';outputTab='source';
  project.code=compileGraph(project.nodes);clearValidation();closeModal();renderAll();persist();$('#workspace').scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});return true;
}
function loadProject(id){
  stopRun(false);persist();const p=store.projects.find(p=>p.id===id);if(!p)return;
  project=p;selected=p.nodes[1]?.id;mode=p.ui?.mode||'diagram';outputTab=p.result?'output':'source';completed=new Set();activeNode=null;logs=[];$('#console-log').innerHTML='';$('#console-count').textContent='';clearValidation();closeModal();renderAll();persist();$('#workspace').scrollIntoView({behavior:'smooth'});
}
function guide(){
  showModal('Give an idea a little structure.','<div class="guide-copy"><h3>Connect the thought.</h3><p>Start at <strong>Start</strong>. Every block passes its result to the next. Select a block to change its inputs and choose its next block. You can also click a bottom port and then the top port of another block.</p><h3>Make it yours.</h3><p><strong>Input</strong> names a number. <strong>Calculate</strong> uses expressions such as <code>value * 2</code>. <strong>Condition</strong> chooses a true or false path. <strong>Repeat</strong> repeats a calculation up to 100 times. <strong>Output</strong> shows what you made.</p><h3>Watch it work.</h3><p>Run the graph, pause between blocks, or use the step button. The Console shows what happened. Cycles, missing inputs and invalid budgets stop with a message.</p><h3>Connect your screens.</h3><p>Open Build to combine your saved tools or valid graphs with blank screens. Choose a start, add transitions, run the complete app, save it privately, or download a self-contained HTML app.</p><h3>Keep your idea.</h3><p>Changes save in this browser. My projects keeps separate projects. Export JSON to move a graph, or download the generated JavaScript to keep the code.</p><div class="notice">Describe generates real HTML, CSS and JavaScript through OpenAI. Revisions and earlier tool versions stay together. AI builds use API credit; using a finished tool does not call the model. Sketch stores visual notes. Wallet signatures and payments are not connected.</div></div>');
}
function about(){
  showModal('About NODRA.','<div class="guide-copy"><p>NODRA turns ideas into working browser apps. Describe a tool, edit its code, connect screens and give the finished version a link.</p><h3>Make it work</h3><p>Workspace combines visual blocks, arithmetic, conditions, bounded repeats, sketch notes and AI-generated HTML, CSS and JavaScript. Build connects up to 12 editable screens with a start screen, declared transitions and shared app data.</p><h3>Keep and share</h3><p>Drafts stay in your browser. Save privately stores an app version in your guest workspace. Publish app creates a separate public snapshot you can update or unpublish. Export HTML for a self-contained app, or JSON to keep editing on another device.</p><h3>Robinhood Chain tools</h3><p>The network reader checks the public RPC chain ID and displays the block, ETH gas price and timestamp. The budget planner calculates from your own ETH inputs. These tools plan and read; they do not execute trades or transfers.</p><h3>AI generation</h3><p>Descriptions generate real tool code through the connected OpenAI account, within the displayed allowance. Saved request IDs let you resume checking a build after reload. Running or editing finished screens does not create a model request.</p><p><a href="/docs">Read the docs and verify the product ↗</a> · <a href="/share?example=eth-budget">Try a three-screen app ↗</a></p></div>');
}
function blockMenu(){
  showModal('Add a little logic.','<div class="block-choice-grid">'+Object.entries(TYPES).map(([type,t])=>'<button class="block-choice" data-add="'+type+'"><strong>'+esc(t.label)+'</strong><span>'+esc(t.detail)+'</span></button>').join('')+'</div>');
}
function addBlock(type){
  if(!TYPES[type])return;if(project.nodes.length>=25){toast('A graph supports up to 25 blocks.');return;}
  const n=makeNode(type,project.nodes.length);n.x=70;n.y=45+project.nodes.length*35;
  project.nodes.push(n);selected=n.id;dirty();renderGraph();renderBlocks();renderInspector();closeModal();toast('Added '+TYPES[type].label+'. Connect it to your graph.');checkGraph(true);
}
function removeBlock(){
  const n=project.nodes.find(n=>n.id===selected);if(!n)return;
  project.nodes=project.nodes.filter(x=>x.id!==n.id);for(const x of project.nodes){if(x.next===n.id)x.next=n.next;if(x.otherwise===n.id)x.otherwise=n.next;}
  selected=project.nodes[0]?.id;dirty();renderAll();checkGraph(true);toast('Removed '+n.name);
}
function download(name,data,type='text/plain'){
  const url=URL.createObjectURL(new Blob([data],{type})),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),3000);
}
function safeName(){return project.name.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'nodra-project';}
function exportProject(){download(safeName()+'.json',JSON.stringify({version:1,name:project.name,nodes:project.nodes,code:project.code,sketch:project.sketch,artifact:project.artifact,artifactState:project.artifactState},null,2),'application/json');toast('Project exported as JSON');}
function renderHistory(){
  showModal('The things you have run',project.history.length?project.history.map(h=>'<div class="run-history-row"><div><strong>'+esc(h.name)+'</strong><p>'+esc(time(h.at))+' / '+(h.kind==='ai'?'AI build':h.kind==='code'?'JavaScript sandbox':h.blocks+' blocks')+' / '+esc(h.result.type)+'</p></div><button data-action="restore-result" data-id="'+h.id+'">View result</button></div>').join(''):'<p class="empty-note">Run this project to start its history.</p>');
}
function drawSketch(){
  const canvas=$('#sketch-canvas'),ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);
  for(const s of project.sketch||[]){
    ctx.strokeStyle=s.erase?'white':'#2546e8';ctx.lineWidth=s.erase?24:3;ctx.lineCap='round';ctx.lineJoin='round';ctx.beginPath();
    s.points.forEach((p,i)=>i?ctx.lineTo(p[0],p[1]):ctx.moveTo(p[0],p[1]));ctx.stroke();
  }
}
$('#sketch-canvas').addEventListener('pointerdown',e=>{
  if((project.sketch||[]).length>=200){toast('This sketch has 200 strokes. Export it or clear some strokes.');return;}
  drawing=true;e.target.setPointerCapture(e.pointerId);stroke={erase:sketchTool==='eraser',points:[]};project.sketch??=[];project.sketch.push(stroke);sketchPoint(e);
});
function sketchPoint(e){if(!drawing||!stroke)return;const rect=e.target.getBoundingClientRect();if(stroke.points.length<1500)stroke.points.push([(e.clientX-rect.left)*1000/rect.width,(e.clientY-rect.top)*650/rect.height]);drawSketch();}
$('#sketch-canvas').addEventListener('pointermove',sketchPoint);
$('#sketch-canvas').addEventListener('pointerup',()=>{drawing=false;stroke=null;saveSoon();});
$('#sketch-canvas').addEventListener('pointercancel',()=>{drawing=false;stroke=null;saveSoon();});
document.addEventListener('click',async e=>{
  const codeTab=e.target.closest('[data-artifact-code]');if(codeTab){artifactCodeTab=codeTab.dataset.artifactCode;renderCodeEditor();return;}
  const el=e.target.closest('[data-action],[data-mode],[data-output-tab],[data-add],[data-node-select],[data-port],[data-prompt]');if(!el)return;
  if(el.dataset.port){
    e.stopPropagation();
    if(el.dataset.port==='out'){pendingConnection={from:el.dataset.id,branch:el.dataset.branch};renderGraph();}
    else if(pendingConnection){const n=project.nodes.find(x=>x.id===pendingConnection.from);if(n&&n.id!==el.dataset.id){n[pendingConnection.branch]=el.dataset.id;pendingConnection=null;dirty();renderGraph();renderInspector();checkGraph(true);}}
    return;
  }
  if(el.dataset.nodeSelect){selected=el.dataset.nodeSelect;renderGraph();renderBlocks();renderInspector();return;}
  if(el.dataset.mode){setMode(el.dataset.mode);return;}
  if(el.dataset.outputTab){setOutput(el.dataset.outputTab);return;}
  if(el.dataset.add){addBlock(el.dataset.add);return;}
  if(el.dataset.prompt){project.descriptionDraft=el.dataset.prompt;$('#description-input').value=project.descriptionDraft;$('#description-message').textContent='';saveSoon();return;}
  const action=el.dataset.action;
  if(action==='templates')openTemplates();
  else if(action==='send-to-build'){if(!project.artifact&&!checkGraph()){toast('Fix the graph before adding it to an app.');return;}persist(true);location.href='build.html?tool='+encodeURIComponent(project.id);}
  else if(action==='projects')openProjects();
  else if(action==='guide')guide();
  else if(action==='about')about();
  else if(action==='new')newProject('blank');
  else if(action==='load-template')newProject(el.dataset.template);
  else if(action==='open-project')loadProject(el.dataset.id);
  else if(action==='close-modal')closeModal();
  else if(action==='save'){persist(true);toast('Project saved in this browser');}
  else if(action==='validate'){if(usesArtifact()){try{validateArtifact(project.artifact);toast('JavaScript syntax is valid. Run the tool to check its behavior.');}catch(e){toast(e.message);}}else checkGraph(true);}
  else if(action==='run'){if(usesArtifact())runArtifact();else if(mode==='describe'){toast('Describe a tool and press Generate tool.');}else if(mode==='code')runCode();else startGraph();}
  else if(action==='step')startGraph(true);
  else if(action==='pause'){if(!run)return;run.paused=!run.paused;clearTimeout(loopTimer);renderSummary();addLog(run.paused?'Paused between blocks.':'Resuming.');if(!run.paused)nextStep();}
  else if(action==='stop')stopRun();
  else if(action==='fit-graph')fitGraph();
  else if(action==='zoom-in')setGraphZoom(graphZoom+.1);
  else if(action==='zoom-out')setGraphZoom(graphZoom-.1);
  else if(action==='arrange-graph')arrangeGraph();
  else if(action==='select-block'){selected=el.dataset.id;renderBlocks();renderInspector();}
  else if(action==='delete-block')removeBlock();
  else if(action==='add-menu')blockMenu();
  else if(action==='copy-code'){try{await navigator.clipboard.writeText(usesArtifact()?artifactDocument(project.artifact,project.artifactState||{},uid(),{standalone:true}):mode==='code'?$('#code-editor').value:compileGraph(project.nodes));toast('Source copied');}catch{toast('Clipboard is unavailable. Use Download instead.');}}
  else if(action==='download-code'){if(usesArtifact()){download(safeName()+'.html',artifactDocument(project.artifact,project.artifactState||{},uid(),{standalone:true}),'text/html');toast('Standalone tool downloaded');}else{download(safeName()+'.js',mode==='code'?$('#code-editor').value:compileGraph(project.nodes),'text/javascript');toast('JavaScript downloaded');}}
  else if(action==='export-project')exportProject();
  else if(action==='import')$('#project-file').click();
  else if(action==='mobile-preview'){mobilePreview=!mobilePreview;el.setAttribute('aria-pressed',String(mobilePreview));$('#iframe-shell').classList.toggle('mobile',mobilePreview);}
  else if(action==='clear-console'){logs=[];$('#console-log').innerHTML='';$('#console-count').textContent='';}
  else if(action==='history')renderHistory();
  else if(action==='restore-result'){const h=project.history.find(x=>x.id===el.dataset.id);if(h){if(h.result.type==='artifact'){const v=project.artifactVersions?.find(x=>x.id===h.result.data.buildId)||{artifact:h.result.data,state:{},at:h.at};restoreArtifact(project,v);}else{project.result=copy(h.result);project.resultAt=h.at;project.resultStale=true;setOutput('output');persist();}closeModal();}}
  else if(action==='code-from-graph'){$('#code-editor').value=compileGraph(project.nodes);project.code=$('#code-editor').value;saveSoon();toast('Code updated from the graph');}
  else if(action==='pen'||action==='eraser'){sketchTool=action;document.querySelectorAll('[data-action="pen"],[data-action="eraser"]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.action===action)));}
  else if(action==='undo-sketch'){project.sketch.pop();drawSketch();saveSoon();}
  else if(action==='clear-sketch'){project.sketch=[];drawSketch();saveSoon();}
  else if(action==='export-sketch'){const a=document.createElement('a');a.download=safeName()+'-sketch.png';a.href=$('#sketch-canvas').toDataURL('image/png');a.click();toast('Sketch exported');}
  else if(action==='reset'){const snapshot=copy(project);snapshot.id=uid();snapshot.name=project.name+' (before reset)';store.archived.unshift(snapshot);const template=createTemplate(project.template||'blank');stopRun(false);project.nodes=template.nodes;project.result=null;project.resultStale=false;project.code=compileGraph(project.nodes);selected=project.nodes[1]?.id;completed.clear();clearValidation();renderAll();persist();toast('Graph reset. The previous version is in Recently archived.');}
  else if(action==='archive-project'){
    if(store.projects.length===1){toast('Keep at least one open project. Create a new one before archiving.');return;}
    const p=store.projects.find(x=>x.id===el.dataset.id);if(!p)return;store.archived.unshift(p);store.projects=store.projects.filter(x=>x.id!==p.id);
    if(p.id===project.id){stopRun(false);project=store.projects[0];selected=project.nodes[1]?.id;renderAll();}
    persist();openProjects();toast('Archived. You can restore it below.');
  }else if(action==='restore-project'){
    const p=store.archived.find(x=>x.id===el.dataset.id);if(!p||store.projects.length>=12)return;
    store.archived=store.archived.filter(x=>x.id!==p.id);store.projects.unshift(p);persist();openProjects();toast('Project restored');
  }
});
$('#inspector').addEventListener('input',e=>{
  const n=project.nodes.find(n=>n.id===selected);if(!n)return;
  const key=e.target.dataset.param;if(!key)return;
  if(key==='name')n.name=e.target.value;else n.params[key]=e.target.type==='number'?(e.target.value===''?'':Number(e.target.value)):e.target.value;
  dirty();renderGraph();renderBlocks();clearValidation();
});
$('#inspector').addEventListener('change',e=>{
  const n=project.nodes.find(n=>n.id===selected);if(!n)return;
  if(e.target.dataset.link){n[e.target.dataset.link]=e.target.value||null;pendingConnection=null;dirty();renderGraph();checkGraph(true);}
});
$('#project-name').addEventListener('input',e=>{project.name=e.target.value||'Untitled idea';saveSoon();});
$('#description-input').addEventListener('input',e=>{project.descriptionDraft=e.target.value.slice(0,6000);saveSoon();});
$('#code-editor').addEventListener('input',e=>{if(run)stopRun(false);if(project.artifact)project.artifact[artifactCodeTab]=e.target.value;else project.code=e.target.value;project.resultStale=!!project.result;renderSource();saveSoon();});
$('#code-editor').addEventListener('keydown',e=>{if(e.key==='Tab'){e.preventDefault();const t=e.target,a=t.selectionStart,b=t.selectionEnd;t.setRangeText('  ',a,b,'end');if(project.artifact)project.artifact[artifactCodeTab]=t.value;else project.code=t.value;saveSoon();}});
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'){pendingConnection=null;renderGraph();}
  if((e.metaKey||e.ctrlKey)&&e.key==='s'){e.preventDefault();persist(true);toast('Project saved');}
  if(e.target.matches('.node')&&['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key)){
    e.preventDefault();const n=project.nodes.find(x=>x.id===e.target.dataset.nodeId);if(!n)return;
    n.x=Math.max(15,Math.min(1500,n.x+(e.key==='ArrowRight'?10:e.key==='ArrowLeft'?-10:0)));n.y=Math.max(20,Math.min(4500,n.y+(e.key==='ArrowDown'?10:e.key==='ArrowUp'?-10:0)));renderGraph();$('[data-node-id="'+n.id+'"]').focus();saveSoon();
  }
  if(e.target.matches('.node')&&(e.key==='Enter'||e.key===' ')){e.preventDefault();selected=e.target.dataset.nodeId;renderGraph();renderInspector();}
});
$('#nodes').addEventListener('pointerdown',e=>{
  const header=e.target.closest('[data-drag]');if(!header)return;
  const n=project.nodes.find(x=>x.id===header.dataset.drag);if(!n)return;
  if(run)stopRun(false);selected=n.id;drag={id:n.id,x:e.clientX,y:e.clientY,oldX:n.x,oldY:n.y};
  header.setPointerCapture(e.pointerId);
});
document.addEventListener('pointermove',e=>{
  if(!drag)return;const n=project.nodes.find(x=>x.id===drag.id);if(!n)return;
  n.x=Math.max(15,Math.min(1500,drag.oldX+(e.clientX-drag.x)/graphZoom));n.y=Math.max(20,Math.min(4500,drag.oldY+(e.clientY-drag.y)/graphZoom));
  const card=$('[data-node-id="'+n.id+'"]');if(card){card.style.left=n.x+'px';card.style.top=n.y+'px';}renderConnections();
});
document.addEventListener('pointerup',()=>{if(drag){drag=null;renderGraph();renderInspector();saveSoon();}});
$('#project-file').addEventListener('change',async e=>{
  const file=e.target.files[0];if(!file)return;
  try{
    if(file.size>1000000)throw new Error('Import a project smaller than 1 MB.');
    const data=JSON.parse(await file.text());
    if(data.version!==1||!Array.isArray(data.nodes)||data.nodes.length<2||data.nodes.length>25)throw new Error('Choose a NODRA version 1 project with 2 to 25 blocks.');
    if(store.projects.length>=12)throw new Error('Archive an open project before importing another.');
    const nodes=data.nodes.map((x,i)=>{
      if(!TYPES[x.type]||typeof x.id!=='string'||x.id.length>70)throw new Error('The file contains an unsupported block.');
      const n=makeNode(x.type,i);n.id=x.id;n.name=String(x.name||TYPES[x.type].label).slice(0,70);n.next=typeof x.next==='string'?x.next:null;n.otherwise=typeof x.otherwise==='string'?x.otherwise:null;n.x=Math.max(15,Math.min(1500,Number(x.x)||180));n.y=Math.max(20,Math.min(4500,Number(x.y)||35+i*133));
      for(const [key,,type]of fields[x.type]||[])if(Object.hasOwn(x.params||{},key))n.params[key]=type==='number'?Number(x.params[key]):String(x.params[key]).slice(0,220);
      return n;
    });
    stopRun(false);persist();project={...createTemplate('blank'),name:String(data.name||'Imported idea').slice(0,60),nodes,code:typeof data.code==='string'?data.code.slice(0,40000):'',sketch:[],template:'blank'};
    if(Array.isArray(data.sketch))project.sketch=data.sketch.slice(0,200).map(s=>({erase:!!s.erase,points:Array.isArray(s.points)?s.points.slice(0,1500).filter(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)).map(p=>[Math.max(0,Math.min(1000,p[0])),Math.max(0,Math.min(650,p[1]))]):[]}));
    if(data.artifact){project.artifact={...validateArtifact(data.artifact),buildId:uid()};project.artifactState=data.artifactState&&JSON.stringify(data.artifactState).length<=100000?data.artifactState:{};}
    store.projects.unshift(project);selected=nodes[1]?.id;mode=project.artifact?'describe':'diagram';outputTab='source';completed.clear();renderAll();checkGraph(true);persist();toast('Project imported. Nothing ran automatically.');
  }catch(error){toast(error.message);}finally{e.target.value='';}
});
$('#modal').addEventListener('click',e=>{if(e.target===$('#modal')){const r=e.target.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)closeModal();}});
window.addEventListener('pagehide',()=>{clearTimeout(saveTimer);persist();stopRun(false);});
project.sketch??=[];project.history??=[];project.code||=compileGraph(project.nodes);
aiBuilder=createAiBuilder({getProject:()=>project,persist:()=>persist(),onBuild:receiveBuild,onRestore:restoreArtifact,toast});
renderAll();persist();aiBuilder.refresh();aiBuilder.resume();
const entryParams=new URLSearchParams(location.search);
if(entryParams.has('idea')){
  try{
    const idea=JSON.parse(sessionStorage.getItem('nodra-idea-handoff'));
    if(typeof idea?.prompt==='string'&&idea.prompt.trim()&&Number.isFinite(idea.createdAt)&&Date.now()-idea.createdAt>=0&&Date.now()-idea.createdAt<3600000){
      if(firstWorkspaceVisit||newProject('blank')){
        setMode('describe');project.descriptionDraft=idea.prompt.trim().slice(0,6000);$('#description-input').value=project.descriptionDraft;persist();
        sessionStorage.removeItem('nodra-idea-handoff');toast('Your idea is ready. Choose Generate tool when you’re ready.');
      }
    }
  }catch{toast('Open a new tool and paste your idea to continue.');}
}else if(['network','budget','counter'].includes(entryParams.get('template')))newProject(entryParams.get('template'));
else if(['describe','diagram','blocks','sketch','code'].includes(entryParams.get('mode')))setMode(entryParams.get('mode'));
if(entryParams.has('idea')||entryParams.has('template')||entryParams.has('mode'))history.replaceState(null,'',location.pathname);
$('.mode-tabs').addEventListener('keydown',e=>{
  if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
  const tabs=[...document.querySelectorAll('[data-mode]')],index=tabs.indexOf(document.activeElement);if(index<0)return;
  e.preventDefault();const next=e.key==='Home'?0:e.key==='End'?tabs.length-1:(index+(e.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;
  setMode(tabs[next].dataset.mode);tabs[next].focus();
});

window.dispatchEvent(new Event('nodra-ready'));
