import {carryGrant} from '../shared/app-licenses.mjs';
import {normalizeApp,inspectApp,starterApp,blankScreen,copyApp} from '../shared/app-model.mjs';
import {compileApplication,mountApplication,standaloneApplication} from './app-runtime.mjs';
import {readNetwork} from './engine.mjs';
import {projectTool} from './graph-tool.mjs';
import {storageKey} from './platform.mjs';
import {setupPublication} from './publication.mjs';
import {setupAppManager} from './app-manager.mjs';
import {galleryApp,remixApp} from '../shared/gallery-apps.mjs';
import {REMIX_HANDOFF,readRemixHandoff} from './remix.mjs';
const $=s=>document.querySelector(s),esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const KEY=storageKey('nodra-apps-v1'),TOOLS=storageKey('nodecraft-rh-workspace-v1');
let saved;try{saved=JSON.parse(localStorage.getItem(KEY));}catch{}
const entries=[];for(const e of saved?.entries||[])try{entries.push({...e,app:normalizeApp(e.app)});}catch{}
if(!entries.length)entries.push({app:starterApp(),revision:0,dirty:true});
let entry=entries.find(x=>x.app.id===saved?.currentId)||entries[0],selected=entry.app.screens[0].id,source='html',runtime=null,cloud=[],undo=null,saveTimer,toastTimer,rpcTimes=[];
const current=()=>entry.app.screens.find(s=>s.id===selected)||entry.app.screens[0];
function toast(message){$('#build-toast').textContent=message;$('#build-toast').classList.add('visible');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#build-toast').classList.remove('visible'),4200);}
function persist(changed=false){
 if(changed){entry.autoResume=false;entry.dirty=true;entry.app.updatedAt=Date.now();$('#app-draft-status').textContent=runtime?'Draft changed':'Draft';}
 let stored=true;try{localStorage.setItem(KEY,JSON.stringify({version:1,currentId:entry.app.id,entries}));$('#save-app-status').textContent=entry.dirty?'Browser draft / not saved privately':entry.revision?'Saved privately / version '+entry.revision:'Saved in this browser';}catch{stored=false;$('#save-app-status').textContent='Storage full. Export JSON to keep your work.';}
 $('#open-app').disabled=!entry.revision;
 return stored;
}
function changed(){persist(true);clearTimeout(saveTimer);saveTimer=setTimeout(()=>{renderList();renderPicker();},250);}
function report(errors=[],warnings=[]){const el=$('#build-report');el.hidden=!errors.length&&!warnings.length;el.classList.toggle('error',!!errors.length);el.textContent=[...errors,...warnings.map(x=>'Note: '+x)].join('\n');}
async function api(path,options={}){const r=await fetch(path,{...options,headers:{'content-type':'application/json',...options.headers}});let d;try{d=await r.json();}catch{throw Error('Private storage is unavailable. Your browser draft is unchanged.');}if(!r.ok)throw Error(d.error||'The app could not be saved.');return d;}
function renderPicker(){
 $('#app-picker').innerHTML='<optgroup label="On this device">'+entries.map(e=>'<option value="local:'+e.app.id+'" '+(e===entry?'selected':'')+'>'+esc(e.app.name)+'</option>').join('')+'</optgroup>'+(cloud.length?'<optgroup label="Private saved versions">'+cloud.map(a=>'<option value="cloud:'+a.id+'">'+esc(a.name)+' / v'+a.revision+'</option>').join('')+'</optgroup>':'');
}
function renderList(){
 const app=entry.app;
 $('#screen-count').textContent=app.screens.length+'/12';
 $('#screen-list').innerHTML=app.screens.map(s=>'<div class="screen-item"><button class="screen-select" data-screen="'+s.id+'" aria-current="'+(s.id===selected)+'"><strong>'+esc(s.name)+(app.start===s.id?'<span class="start-tag">Start</span>':'')+'</strong><small>'+esc(s.id)+' / '+s.links.length+' transition'+(s.links.length===1?'':'s')+'</small></button></div>').join('');
 $('#start-screen').innerHTML=app.screens.map(s=>'<option value="'+s.id+'" '+(s.id===app.start?'selected':'')+'>'+esc(s.name)+'</option>').join('');
}
function renderEditor(){
 const s=current();selected=s.id;$('#editor-title').textContent=s.name;$('#screen-name').value=s.name;
 document.querySelectorAll('[data-source]').forEach(x=>x.setAttribute('aria-selected',String(x.dataset.source===source)));
 $('#screen-source').value=s.artifact[source];$('#screen-source').setAttribute('aria-label','Screen '+(source==='js'?'JavaScript':source.toUpperCase()));
 $('#source-meta').textContent=s.artifact[source].split('\n').length+' lines / '+s.artifact[source].length+' characters';
 $('#transition-list').innerHTML=s.links.length?s.links.map(l=>'<div class="transition" data-transition="'+l.id+'"><div class="transition-main"><input aria-label="Transition label" data-link-field="label" maxlength="60" value="'+esc(l.label)+'"><select aria-label="Destination screen" data-link-field="target">'+(!entry.app.screens.some(x=>x.id===l.target)?'<option value="">Choose screen…</option>':'')+entry.app.screens.map(x=>'<option value="'+x.id+'" '+(l.target===x.id?'selected':'')+'>'+esc(x.name)+'</option>').join('')+'</select><button data-remove-link="'+l.id+'" aria-label="Remove '+esc(l.label||'transition')+'">×</button></div><div class="transition-extra"><label><input type="checkbox" data-link-field="showButton" '+(l.showButton!==false?'checked':'')+'>Navigation button</label><input type="text" aria-label="Button selector" data-link-field="selector" placeholder="Optional selector, e.g. #continue" value="'+esc(l.selector)+'"></div></div>').join(''):'<p class="editor-help">No outgoing transitions. Add one to connect this screen.</p>';
 $('#shared-state').value=JSON.stringify(entry.app.sharedState,null,2);
}
function tools(){let projects=[];try{projects=JSON.parse(localStorage.getItem(TOOLS))?.projects||[];}catch{}return projects.filter(p=>{try{projectTool(p);return true;}catch{return false;}});}
function renderTools(){const list=tools();$('#tool-picker').innerHTML=list.length?list.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.name)+'</option>').join(''):'<option value="">No finished tools yet</option>';}
function render(){$('#app-name').value=entry.app.name;renderPicker();renderList();renderEditor();renderTools();persist();}
function stop(){entry.autoResume=false;runtime?.stop();runtime=null;$('#stop-app').disabled=true;}
function run(startAt=null,resume=false){
 try{
  const check=inspectApp(entry.app);report(check.errors,check.warnings);if(check.errors.length){toast('Fix the highlighted issues before running.');return;}
  const compiled=compileApplication(entry.app);stop();
  const prior=entry.app.runState||compiled.initial;
  const state=resume?copyApp(prior):{...copyApp(prior),current:startAt||compiled.start,history:[]};
  runtime=mountApplication($('#app-runtime'),compiled,{state,onChange(value){entry.app.runState=value;persist();},onStatus(message,kind){$('#app-run-status').textContent=message;$('#app-run-status').dataset.kind=kind;},readNetwork:async network=>{rpcTimes=rpcTimes.filter(t=>Date.now()-t<5000);if(rpcTimes.length>=3)throw Error('Wait a few seconds before another RH read.');rpcTimes.push(Date.now());return readNetwork(network);}});
  entry.autoResume=true;$('#stop-app').disabled=false;$('#app-draft-status').textContent='Assembled';persist();return compiled;
 }catch(e){report([e.message]);toast('The app needs a correction.');}
}
async function refreshCloud(){try{cloud=(await api('/api/apps')).apps;renderPicker();}catch(e){$('#save-app-status').textContent='Browser draft / '+e.message;}}
async function save(saving=entry){
 const button=$('#save-app'),snapshot=copyApp(saving.app);button.disabled=true;button.textContent='Saving…';
 try{const data=await api('/api/apps/'+saving.app.id,{method:'PUT',body:JSON.stringify({app:snapshot,baseRevision:saving.revision||0})});saving.revision=data.revision;saving.dirty=JSON.stringify(saving.app)!==JSON.stringify(snapshot);persist();await refreshCloud();toast('Saved privately. Your app is available in this workspace.');return true;}
 catch(e){report([e.message]);toast(e.message);return false;}
 finally{button.disabled=false;button.textContent='Save privately';}
}
function download(name,text,type){const a=document.createElement('a'),url=URL.createObjectURL(new Blob([text],{type}));a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1200);}
const fileName=()=>entry.app.name.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'nodra-app';
function newEntry(app){if(entries.length>=12)throw Error('This browser holds up to 12 apps. Export your work before starting a separate browser workspace.');stop();entry={app,revision:0,dirty:true};entries.unshift(entry);selected=app.screens[0].id;undo=null;$('#undo-screen').hidden=true;report();render();}
function addTool(id){const p=tools().find(x=>x.id===id);if(!p)throw Error('Finish a tool or fix its Workspace graph first, then add it here.');if(entry.app.screens.length>=12)throw Error('An app can contain up to 12 screens.');const s=blankScreen(undefined,p.name);s.artifact=projectTool(p);s.state=copyApp(p.artifactState||{});entry.app.screens.push(s);selected=s.id;changed();renderList();renderEditor();toast('Tool copied. Your Workspace original is unchanged.');}
async function loadPrivate(id){
 const data=await api('/api/apps/'+id);const app=normalizeApp(data.app);let local=entries.find(x=>x.app.id===id);
 if(local?.dirty){const backup={app:copyApp(local.app),revision:0,dirty:true};backup.app.id=crypto.randomUUID();backup.app.name+=' (browser draft)';if(entries.length<12)entries.push(backup);else throw Error('Export this browser draft before loading the saved version.');}
 stop();if(local){local.app=app;local.revision=data.revision;local.dirty=false;entry=local;}else{if(entries.length>=12)throw Error('This browser already has 12 apps. Open the saved app directly instead.');entry={app,revision:data.revision,dirty:false};entries.push(entry);}selected=app.screens[0].id;report();render();toast('Loaded private version '+data.revision+'. Press Run app to start it.');
}
$('#app-picker').addEventListener('change',async e=>{const [type,id]=e.target.value.split(':');try{if(type==='cloud')await loadPrivate(id);else{stop();entry=entries.find(x=>x.app.id===id);selected=entry.app.screens[0].id;report();render();}}catch(e){toast(e.message);renderPicker();}});
$('#app-name').addEventListener('input',e=>{entry.app.name=e.target.value||'Untitled app';changed();});$('#app-name').addEventListener('change',renderPicker);
$('#screen-name').addEventListener('input',e=>{current().name=e.target.value||'Untitled screen';current().artifact.title=current().name;$('#editor-title').textContent=current().name;changed();});
$('#screen-source').addEventListener('input',e=>{current().artifact[source]=e.target.value;$('#source-meta').textContent=e.target.value.split('\n').length+' lines / '+e.target.value.length+' characters';changed();});
$('#screen-source').addEventListener('keydown',e=>{if(e.key==='Tab'){e.preventDefault();const t=e.target;t.setRangeText('  ',t.selectionStart,t.selectionEnd,'end');t.dispatchEvent(new Event('input'));}});
$('#start-screen').addEventListener('change',e=>{entry.app.start=e.target.value;changed();renderList();});
$('#transition-list').addEventListener('input',e=>{const field=e.target.dataset.linkField;if(!field)return;const l=current().links.find(x=>x.id===e.target.closest('[data-transition]').dataset.transition);l[field]=e.target.type==='checkbox'?e.target.checked:e.target.value;changed();});
$('#guide-open').addEventListener('click',()=>$('#build-guide').showModal());$('#guide-close').addEventListener('click',()=>$('#build-guide').close());
$('#app-import-file').addEventListener('change',async e=>{const file=e.target.files[0];try{if(!file)return;if(file.size>1250000)throw Error('Import an app JSON file under 1.1 MB.');const app=carryGrant(normalizeApp(JSON.parse(await file.text())));app.id=crypto.randomUUID();app.name+=' (imported)';newEntry(app);toast('App imported as a new draft. Nothing ran automatically.');}catch(e){toast(e.message);}finally{e.target.value='';}});
function doExport(){const compiled=compileApplication(entry.app);const html=standaloneApplication(compiled);$('#export-source').value=html;$('#export-details').open=true;return html;}
document.addEventListener('click',async e=>{
 const screen=e.target.closest('[data-screen]');if(screen){selected=screen.dataset.screen;renderList();renderEditor();return;}
 const tab=e.target.closest('[data-source]');if(tab){source=tab.dataset.source;renderEditor();return;}
 const removeLink=e.target.closest('[data-remove-link]');if(removeLink){current().links=current().links.filter(x=>x.id!==removeLink.dataset.removeLink);changed();renderEditor();return;}
 const action=e.target.closest('[data-build-action]')?.dataset.buildAction;if(!action)return;
 try{
  if(action==='run')run();else if(action==='preview')run(current().id);else if(action==='stop')stop();else if(action==='save')await save();
  else if(action==='new'){const s=blankScreen('home','Home');newEntry({schema:'nodra.app.v1',id:crypto.randomUUID(),name:'Untitled app',start:s.id,screens:[s],sharedState:{}});}
  else if(action==='example')newEntry(starterApp());
  else if(action==='blank'){if(entry.app.screens.length>=12)throw Error('An app can contain up to 12 screens.');const s=blankScreen();entry.app.screens.push(s);selected=s.id;changed();renderList();renderEditor();}
  else if(action==='add-tool')addTool($('#tool-picker').value);
  else if(action==='duplicate'){if(entry.app.screens.length>=12)throw Error('An app can contain up to 12 screens.');const s=copyApp(current());s.id='screen-'+crypto.randomUUID().slice(0,8);s.name+=' copy';s.links.forEach(l=>l.id=crypto.randomUUID());entry.app.screens.push(s);selected=s.id;changed();renderList();renderEditor();}
  else if(action==='remove'){if(entry.app.screens.length===1)throw Error('Keep at least one screen in the app.');undo=copyApp(entry.app);const id=current().id;entry.app.screens=entry.app.screens.filter(x=>x.id!==id);for(const s of entry.app.screens)s.links=s.links.filter(l=>l.target!==id);if(entry.app.start===id)entry.app.start=entry.app.screens[0].id;selected=entry.app.screens[0].id;$('#undo-screen').hidden=false;changed();renderList();renderEditor();toast('Screen and its transitions removed. Undo is available.');}
  else if(action==='undo'){if(undo){entry.app=undo;undo=null;selected=entry.app.screens[0].id;$('#undo-screen').hidden=true;changed();renderList();renderEditor();toast('Screen and transitions restored.');}}
  else if(action==='link'){if(current().links.length>=8)throw Error('Use up to 8 transitions per screen.');current().links.push({id:crypto.randomUUID(),label:'Continue',target:entry.app.screens.find(x=>x.id!==selected)?.id||selected,selector:'',showButton:true});changed();renderList();renderEditor();}
  else if(action==='check'){const r=inspectApp(entry.app);report(r.errors,r.warnings);if(!r.errors.length&&!r.warnings.length)report([],['Every screen is reachable. The app is ready to run.']);}
  else if(action==='apply-data'){entry.app.sharedState=JSON.parse($('#shared-state').value);if(JSON.stringify(entry.app.sharedState).length>100000)throw Error('Keep app data under 100 KB.');delete entry.app.runState;changed();toast('Starting data applied. Run app to use it.');}
  else if(action==='mobile'){const on=$('#mobile-app').getAttribute('aria-pressed')!=='true';$('#mobile-app').setAttribute('aria-pressed',String(on));$('#app-preview-shell').classList.toggle('mobile',on);}
  else if(action==='export'){download(fileName()+'.json',JSON.stringify(normalizeApp(entry.app),null,2),'application/json');toast('Editable app project exported.');}
  else if(action==='import')$('#app-import-file').click();
  else if(action==='export-source')doExport();
  else if(action==='download'){const html=doExport();download(fileName()+'.html',html,'text/html');toast('App exported with every screen, transition and local runtime.');}
  else if(action==='open'){compileApplication(entry.app);if(entry.dirty&&!await save())return;location.href='run.html?app='+encodeURIComponent(entry.app.id);}
 }catch(e){report([e.message]);toast(e.message);}
});
window.addEventListener('pagehide',()=>{clearTimeout(saveTimer);persist();runtime?.stop();});
setupPublication({getEntry:()=>entry,save,api,toast});
setupAppManager({api,getEntries:()=>entries,saveEntry:save,refresh:refreshCloud,toast,open:async(id,local)=>{if(local){stop();entry=entries.find(e=>e.app.id===id);selected=entry.app.screens[0].id;render();}else await loadPrivate(id);},removeLocal:id=>{const index=entries.findIndex(e=>e.app.id===id);if(index<0)return;const wasCurrent=entries[index]===entry;if(wasCurrent)stop();entries.splice(index,1);if(wasCurrent){entry=entries[0]||{app:starterApp(),revision:0,dirty:true};if(!entries.length)entries.push(entry);selected=entry.app.screens[0].id;render();}persist();}});
render();refreshCloud();
const params=new URL(location.href).searchParams,example=params.get('example'),remix=params.get('remix'),published=params.get('published'),toolId=params.get('tool');
if(example||remix||published)try{
 let app;
 if(published){
  if(!/^[a-f0-9-]{36}$/.test(published))throw Error('Choose a published app from the gallery.');
  $('#save-app-status').textContent='Opening shared app…';
  const response=await fetch('/api/public/apps/'+published,{credentials:'same-origin',cache:'no-store'}),data=await response.json();if(data.requiresPurchase){location.href='/share?id='+published;throw Error('Purchase this app to unlock its editable source.');}if(!response.ok)throw Error(data.error||'This shared app is unavailable. Choose another from the gallery.');
  app=remixApp(data.app);
 }else app=example?remixApp(galleryApp(example)):normalizeApp(readRemixHandoff(remix,sessionStorage.getItem(REMIX_HANDOFF)));
 // A successful handoff is consumed only after its separate draft is persisted.
 const existing=entries.find(e=>e.app.id===app.id);
 if(existing){stop();entry=existing;selected=app.screens[0].id;render();}else newEntry(app);
 if(persist()){
  if(remix)sessionStorage.removeItem(REMIX_HANDOFF);
  history.replaceState(null,'',location.pathname);
  toast('Your remix is ready. Edit the screens, run the app, then save your version.');
 }else report(['Your remix is open in memory. Save privately or export JSON before leaving.']);
}catch(e){report([e.message]);toast(e.message);}
if(toolId)try{addTool(toolId);}catch(e){toast(e.message);}finally{history.replaceState(null,'',location.pathname);}
if(!example&&!remix&&!published&&!toolId){if(!saved)run();else if(entry.autoResume)run(null,true);}

window.dispatchEvent(new Event('nodra-ready'));
