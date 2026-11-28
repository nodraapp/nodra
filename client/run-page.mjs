import {compileApplication,mountApplication} from './app-runtime.mjs';
import {readNetwork} from './engine.mjs';
import {storageKey} from './platform.mjs';
const status=document.querySelector('#run-status');let runtime,rpcTimes=[];
try{
 const id=new URL(location.href).searchParams.get('app');if(!/^[a-f0-9-]{36}$/.test(id||''))throw Error('Choose a saved app in Build and press Open saved app.');
 const r=await fetch('/api/apps/'+id);const d=await r.json();if(!r.ok)throw Error(d.error||'The app could not be loaded.');
 const compiled=compileApplication(d.app);document.querySelector('#run-name').textContent=d.app.name;document.title=d.app.name+' / NODRA';
 runtime=mountApplication(document.querySelector('#app-runtime'),compiled,{storageKey:storageKey('nodra-run-'+id),onStatus:message=>{status.textContent=message;},readNetwork:async network=>{rpcTimes=rpcTimes.filter(t=>Date.now()-t<5000);if(rpcTimes.length>=3)throw Error('Wait before another RH network read.');rpcTimes.push(Date.now());return readNetwork(network);}});
}catch(e){status.textContent='App unavailable';const p=document.createElement('p');p.className='run-loading';p.textContent=e.message;document.querySelector('#app-runtime').replaceChildren(p);}
window.addEventListener('pagehide',()=>runtime?.stop());
