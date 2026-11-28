import {guardJavaScript,validateArtifact} from '../shared/guard.mjs';
export {validateArtifact};
const safeJSON=x=>JSON.stringify(x).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
const scriptText=x=>x.replace(/<\/script/gi,'<\\/script');
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function artifactSource(a){return '<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1">\n<title>'+esc(a.title)+'</title>\n<style>\n'+a.css+'\n</style>\n</head>\n<body>\n'+a.html+'\n<script>\n'+scriptText(a.js)+'\n</script>\n</body>\n</html>';}
export function artifactDocument(input,state,channel,{standalone=false,appContext=null}={}){
  const artifact=validateArtifact(input);
  const parser=new DOMParser(),document=parser.parseFromString('<body>'+artifact.html+'</body>','text/html');
  document.querySelectorAll('script,iframe,object,embed,base,meta,link').forEach(el=>el.remove());
  for(const el of document.body.querySelectorAll('*'))for(const a of [...el.attributes])if(/^on/i.test(a.name)||/^(?:javascript|vbscript):/i.test(a.value)||['srcdoc','formaction','action','target','style'].includes(a.name))el.removeAttribute(a.name);
  const guard='__ncGuard_'+channel.replace(/[^a-zA-Z0-9_]/g,'');
  const code=guardJavaScript(artifact.js,guard);
  const runtime=`const channel=${safeJSON(channel)},standalone=${standalone},initialState=${safeJSON(state||{})},appContext=${safeJSON(appContext)};
const storageKey='nodecraft-export-'+${safeJSON(String(input.buildId||artifact.title).slice(0,120))};let currentState=initialState,turnWork=0;const pending=new Map();
function applyTheme(theme){document.documentElement.dataset.nodraTheme=theme==='dark'?'dark':'light';}applyTheme(${safeJSON(globalThis.document.documentElement.dataset.theme||'light')});
addEventListener('message',e=>{if(e.source===parent&&e.data?.channel===channel&&e.data?.kind==='theme-update')applyTheme(e.data.theme);});
let sharedState={},initialize;const initialized=appContext?new Promise(resolve=>initialize=resolve):Promise.resolve();
function send(kind,data={}){if(!standalone)parent.postMessage({channel,kind,screenId:appContext?.screenId,...data},'*');}
function ${guard}(){if(++turnWork>100000)throw new Error('A loop exceeded the preview limit. Revise the tool before running it again.');}
setInterval(()=>{turnWork=0;},20);
window.nodecraft=Object.freeze({
 getState:()=>JSON.parse(JSON.stringify(currentState)),
 setState(value){const data=JSON.stringify(value);if(data.length>100000)throw new Error('Keep tool state under 100 KB.');currentState=JSON.parse(data);if(standalone){try{localStorage.setItem(storageKey,data);}catch{}}else send('tool-state',{value:currentState});},
 download(name,text,type='text/plain'){const url=URL.createObjectURL(new Blob([String(text)],{type}));const a=document.createElement('a');a.href=url;a.download=String(name).replace(/[^a-zA-Z0-9_.-]/g,'_').slice(0,100);a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);},
 readNetwork(network='mainnet'){if(!['mainnet','testnet'].includes(network))return Promise.reject(new Error('Choose mainnet or testnet.'));if(standalone)return Promise.reject(new Error('Network reads are available inside Nodecraft.'));return new Promise((resolve,reject)=>{const id=crypto.randomUUID();const timer=setTimeout(()=>{pending.delete(id);reject(new Error('The public network read timed out.'));},12000);pending.set(id,{resolve,reject,timer});send('tool-rpc',{id,network});});}
});
window.nodra=Object.freeze({getState:window.nodecraft.getState,setState:window.nodecraft.setState,download:window.nodecraft.download,readNetwork:window.nodecraft.readNetwork,getAppState:()=>JSON.parse(JSON.stringify(sharedState)),setAppState(value){if(!appContext)throw Error('Open this screen in Build to use app data.');const data=JSON.stringify(value);if(data.length>100000)throw Error('Keep app data under 100 KB.');sharedState=JSON.parse(data);send('app-state',{value:sharedState});},go(target){if(!appContext)throw Error('Open this screen in Build to navigate.');send('app-navigate',{target:String(target)});}});
if(appContext){
 addEventListener('message',e=>{if(e.source!==parent||e.data?.channel!==channel||e.data?.kind!=='app-init'||!initialize)return;applyTheme(e.data.theme);currentState=e.data.screenState||{};sharedState=e.data.sharedState||{};initialize();initialize=null;});
 document.addEventListener('click',e=>{const a=e.target.closest('a');if(a)e.preventDefault();const target=e.target.closest('[data-nodra-go]');if(target){e.preventDefault();window.nodra.go(target.getAttribute('data-nodra-go'));return;}for(const link of appContext.links||[])if(link.selector){try{if(e.target.closest(link.selector)){e.preventDefault();window.nodra.go(link.target);return;}}catch{}}});
 send('app-boot');
}
if(standalone){try{currentState=JSON.parse(localStorage.getItem(storageKey))||initialState;}catch{}}
addEventListener('message',e=>{if(e.source!==parent||e.data?.channel!==channel||e.data?.kind!=='tool-rpc-result')return;const p=pending.get(e.data.id);if(!p)return;clearTimeout(p.timer);pending.delete(e.data.id);e.data.error?p.reject(new Error(e.data.error)):p.resolve(e.data.value);});
addEventListener('error',e=>send('tool-error',{message:String(e.message).slice(0,700)}));
addEventListener('unhandledrejection',e=>send('tool-error',{message:String(e.reason?.message||e.reason).slice(0,700)}));
console.log=(...args)=>send('tool-log',{message:args.map(x=>typeof x==='object'?JSON.stringify(x):String(x)).join(' ').slice(0,2000)});
(async()=>{await initialized;try{${code}\nsend('tool-ready');}catch(error){send('tool-error',{message:String(error.message).slice(0,700)});}})();`;
  return '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\';script-src \'unsafe-inline\';style-src \'unsafe-inline\';img-src data: blob:;font-src data:;connect-src \'none\';form-action \'none\';base-uri \'none\'"><title>'+esc(artifact.title)+'</title><style>:root{--nodra-paper:#fcfdff;--nodra-ink:#202627;--nodra-muted:#667087;--nodra-field:white;--nodra-border:#d4dced;--nodra-accent:#2546e8}:root[data-nodra-theme=dark]{color-scheme:dark;--nodra-paper:#111c30;--nodra-ink:#e9eef9;--nodra-muted:#a2b3cf;--nodra-field:#192740;--nodra-border:#3c4d6a;--nodra-accent:#9bb4ff}*{box-sizing:border-box}body{margin:0;padding:20px;font:16px/1.5 system-ui;color:#202627;background:white}button,input,select,textarea{font:inherit}button{cursor:pointer}button:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible{outline:3px solid #8caf2f;outline-offset:2px}'+artifact.css.replace(/<\/style/gi,'<\\/style')+'</style></head><body>'+document.body.innerHTML+'<script>'+scriptText(runtime)+'</script></body></html>';
}
