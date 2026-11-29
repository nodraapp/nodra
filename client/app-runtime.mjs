import {grantNotices} from '../shared/app-licenses.mjs';
import {normalizeApp,inspectApp} from '../shared/app-model.mjs';
import {artifactDocument} from './artifact.mjs';
export function compileApplication(input){
  const report=inspectApp(input);if(report.errors.length)throw Error(report.errors.join('\n'));
  const app=normalizeApp(input),channel=crypto.randomUUID();
  const documents=Object.fromEntries(app.screens.map(s=>{
    for(const l of s.links)if(l.selector){try{document.createDocumentFragment().querySelector(l.selector);}catch{throw Error(s.name+': “'+l.selector+'” is not a valid button selector.');}}
    return [s.id,artifactDocument(s.artifact,s.state,channel,{appContext:{screenId:s.id,links:s.links}})];
  }));
  return {notices:grantNotices(app),id:app.id,name:app.name,start:app.start,channel,screens:app.screens.map(s=>({id:s.id,name:s.name,links:s.links})),documents,initial:{current:app.start,history:[],sharedState:app.sharedState,screenStates:Object.fromEntries(app.screens.map(s=>[s.id,s.state]))}};
}

// Self-contained on purpose: the same checked runtime ships in HTML exports.
export function mountApplication(container,compiled,options={}){
  const clone=x=>JSON.parse(JSON.stringify(x));
  const byId=new Map(compiled.screens.map(s=>[s.id,s]));
  let disposed=false,timeout,epoch=0;
  let state=clone(options.state||compiled.initial);
  if(options.storageKey)try{const saved=JSON.parse(localStorage.getItem(options.storageKey));if(saved&&typeof saved==='object'&&byId.has(saved.current)&&JSON.stringify(saved).length<1300000)state=saved;}catch{}
  state.current=byId.has(state.current)?state.current:compiled.start;state.history=Array.isArray(state.history)?state.history.filter(x=>byId.has(x)).slice(-50):[];
  state.screenStates={...clone(compiled.initial.screenStates),...(state.screenStates&&typeof state.screenStates==='object'?state.screenStates:{})};state.sharedState??={};
  container.replaceChildren();container.classList.add('app-runtime');
  const toolbar=document.createElement('div');toolbar.className='runtime-toolbar';
  const back=document.createElement('button');back.textContent='Back';back.type='button';back.setAttribute('aria-label','Previous screen');
  const heading=document.createElement('strong');heading.setAttribute('aria-live','polite');
  const restart=document.createElement('button');restart.textContent='Restart';restart.type='button';
  toolbar.append(back,heading,restart);
  const error=document.createElement('p');error.className='runtime-error';error.setAttribute('role','alert');error.hidden=true;
  const frame=document.createElement('iframe');frame.setAttribute('sandbox','allow-scripts allow-forms allow-downloads');frame.setAttribute('referrerpolicy','no-referrer');
  const nav=document.createElement('nav');nav.className='runtime-navigation';nav.setAttribute('aria-label','Screen transitions');
  container.append(toolbar,error,frame,nav);
  function status(message,kind='ready'){options.onStatus?.(message,kind);}
  function persist(){
    const snapshot=clone(state);options.onChange?.(snapshot);
    if(options.storageKey)try{localStorage.setItem(options.storageKey,JSON.stringify(snapshot));}catch{status('Running in memory. Export or save to keep this app data.','warning');}
  }
  function failure(message){error.textContent=String(message).slice(0,700);error.hidden=false;status('Screen needs a fix','error');}
  function show(){
    if(disposed)return;epoch++;clearTimeout(timeout);error.hidden=true;
    const s=byId.get(state.current);heading.textContent=s.name;back.disabled=!state.history.length;frame.title=s.name+' screen';
    nav.replaceChildren();for(const link of s.links.filter(l=>l.showButton!==false)){const button=document.createElement('button');button.type='button';button.textContent=link.label;button.addEventListener('click',()=>navigate(link.target));nav.append(button);}nav.hidden=!nav.children.length;
    frame.srcdoc=compiled.documents[s.id];status('Opening '+s.name+'…','loading');
    timeout=setTimeout(()=>failure('This screen did not finish starting. Check its JavaScript or restart the app.'),6000);persist();
  }
  function navigate(target,backwards=false){
    if(!byId.has(target)){failure('The destination screen is missing. Return to Build and repair the transition.');return;}
    if(!backwards&&!byId.get(state.current).links.some(l=>l.target===target)){failure('Add a transition to this screen in Build first.');return;}
    if(!backwards){state.history.push(state.current);state.history=state.history.slice(-50);}state.current=target;show();
  }
  back.addEventListener('click',()=>{const target=state.history.pop();if(target)navigate(target,true);});
  restart.addEventListener('click',()=>{state.current=compiled.start;state.history=[];show();});
  async function message(event){
    const d=event.data;if(disposed||event.source!==frame.contentWindow||!d||d.channel!==compiled.channel||d.screenId!==state.current)return;
    if(d.kind==='app-boot'){frame.contentWindow.postMessage({channel:compiled.channel,kind:'app-init',screenState:state.screenStates[state.current]||{},sharedState:state.sharedState,theme:document.documentElement.dataset.theme||'light'},'*');return;}
    if(d.kind==='tool-ready'){clearTimeout(timeout);status('Running / '+byId.get(state.current).name);return;}
    if(d.kind==='tool-error'){clearTimeout(timeout);failure(d.message);return;}
    if(d.kind==='tool-state'||d.kind==='app-state'){
      try{const json=JSON.stringify(d.value);if(json.length>100000)throw Error();const value=JSON.parse(json);if(d.kind==='tool-state')state.screenStates[state.current]=value;else state.sharedState=value;persist();}catch{failure('App data must be valid JSON under 100 KB.');}return;
    }
    if(d.kind==='app-navigate'){navigate(String(d.target));return;}
    if(d.kind==='tool-rpc'&&typeof d.id==='string'){
      const source=event.source,currentEpoch=epoch;
      try{if(!options.readNetwork)throw Error('RH network reads require the hosted NODRA runtime.');const value=await options.readNetwork(d.network);if(!disposed&&epoch===currentEpoch)source.postMessage({channel:compiled.channel,kind:'tool-rpc-result',id:d.id,value},'*');}
      catch(e){if(!disposed&&epoch===currentEpoch)source.postMessage({channel:compiled.channel,kind:'tool-rpc-result',id:d.id,error:e.message},'*');}
    }
  }
  function updateTheme(){frame.contentWindow?.postMessage({channel:compiled.channel,kind:'theme-update',theme:document.documentElement.dataset.theme||'light'},'*');}
  window.addEventListener('message',message);window.addEventListener('nodra-theme-change',updateTheme);show();
  return {stop(){disposed=true;clearTimeout(timeout);window.removeEventListener('message',message);window.removeEventListener('nodra-theme-change',updateTheme);frame.removeAttribute('srcdoc');frame.src='about:blank';container.querySelectorAll('button').forEach(x=>x.disabled=true);status('Stopped','stopped');},getState:()=>clone(state)};
}
export function standaloneApplication(compiled){
  const safe=x=>JSON.stringify(x).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
  const title=compiled.name.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const escape=x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const notices=(compiled.notices||[]).map(n=>'<details><summary>'+escape(n.name+' · '+n.licensor.name)+'</summary><pre style="white-space:pre-wrap;text-align:left;max-width:900px;margin:20px auto">'+escape(n.termsText+'\n\nLicensor: '+n.licensor.name+' ('+n.licensor.id+')\nTerms hash: '+n.termsHash)+'</pre></details>').join('');
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\';script-src \'unsafe-inline\';style-src \'unsafe-inline\';frame-src about:;connect-src \'none\';base-uri \'none\';form-action \'none\'"><title>'+title+'</title><style>body{margin:0;background:#f6f8ff;color:#202627;font:16px/1.5 system-ui}main{max-width:1100px;margin:24px auto;background:white;border:1px solid #dce0eb;border-radius:8px;overflow:hidden}.runtime-toolbar,.runtime-navigation{display:flex;align-items:center;gap:12px;padding:14px;border-bottom:1px solid #dce0eb;flex-wrap:wrap}.runtime-toolbar strong{flex:1}button{cursor:pointer;background:white;border:1px solid #ccd5ea;border-radius:4px;padding:9px 14px;font:inherit;min-height:40px}button:focus-visible{outline:3px solid #8caf2f;outline-offset:2px}.runtime-navigation button{background:#c3f53c;border-color:#c3f53c}.app-runtime iframe{display:block;width:100%;height:70vh;min-height:440px;border:0}.runtime-error{padding:14px;color:#a63243}.runtime-navigation{border-top:1px solid #dce0eb;border-bottom:0}footer{padding:12px;font-size:12px;color:#657086;text-align:center}button:disabled{opacity:.4} [hidden]{display:none!important}@media(max-width:600px){main{margin:0;border:0;border-radius:0}.app-runtime iframe{height:75vh}}</style></head><body><main id="app"></main><footer>Made with NODRA / Runs on your device'+notices+'</footer><script>('+mountApplication.toString()+')(document.querySelector("#app"),'+safe(compiled)+',{storageKey:'+safe('nodra-run-'+compiled.id)+'});<\/script></body></html>';
}
