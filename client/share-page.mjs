import {compileApplication,mountApplication,standaloneApplication} from './app-runtime.mjs';
import {galleryApp} from '../shared/gallery-apps.mjs';
import {handoffRemix} from './remix.mjs';
import {readNetwork} from './engine.mjs';
import {nodraAuthor} from '../shared/authors.mjs';
const status=document.querySelector('#run-status');let runtime,rpcTimes=[];
try{
 const params=new URL(location.href).searchParams,example=params.get('example');let data;
 if(example){const app=galleryApp(example);if(example==='eth-budget')app.id='nodra-eth-budget-example';data={app,revision:1,author:nodraAuthor};document.querySelector('.private-label').textContent='Built-in example';}
 else{
  const id=params.get('id');if(!/^[a-f0-9-]{36}$/.test(id||''))throw Error('Open a published app link, or try the ETH budget example from Docs.');
  const response=await fetch('/api/public/apps/'+id,{credentials:'omit',cache:'no-store'});data=await response.json();if(!response.ok)throw Error(data.error||'The published app could not be loaded.');
 }
 const compiled=compileApplication(data.app);document.querySelector('#run-name').textContent=data.app.name;document.title=data.app.name+' / NODRA';
 if(data.author&&(data.author.id==='nodra'||/^[a-f0-9-]{36}$/.test(data.author.id))){const byline=document.querySelector('#run-author');byline.textContent='By '+data.author.name;byline.href='/author?id='+encodeURIComponent(data.author.id);byline.hidden=false;}
 document.querySelector('#published-version').textContent=(example?'Example':'Published')+' version '+data.revision;
 runtime=mountApplication(document.querySelector('#app-runtime'),compiled,{storageKey:'nodra-public-run-'+data.app.id+':'+data.revision,onStatus:message=>{status.textContent=message;},readNetwork:async network=>{rpcTimes=rpcTimes.filter(t=>Date.now()-t<5000);if(rpcTimes.length>=3)throw Error('Wait before another RH read.');rpcTimes.push(Date.now());return readNetwork(network);}});
 const remix=document.querySelector('#remix-app');remix.hidden=false;remix.addEventListener('click',()=>{try{location.assign(handoffRemix(data.app));}catch{status.textContent='Enable browser storage to remix this app. Your running example is unchanged.';}});
 const download=document.querySelector('#download-published');download.hidden=false;download.addEventListener('click',()=>{const url=URL.createObjectURL(new Blob([standaloneApplication(compiled)],{type:'text/html'})),a=document.createElement('a');a.href=url;a.download=data.app.name.toLowerCase().replace(/[^a-z0-9]+/g,'-')+'.html';a.click();setTimeout(()=>URL.revokeObjectURL(url),1200);});
}catch(e){status.textContent='App unavailable';const p=document.createElement('p');p.className='run-loading';p.textContent=e.message;document.querySelector('#app-runtime').replaceChildren(p);}
window.addEventListener('pagehide',()=>runtime?.stop());
