import {appLicenses} from '../shared/app-licenses.mjs';
import {compileApplication,mountApplication,standaloneApplication} from './app-runtime.mjs';
import {galleryApp} from '../shared/gallery-apps.mjs';
import {handoffRemix} from './remix.mjs';
import {readNetwork} from './engine.mjs';
import {nodraAuthor} from '../shared/authors.mjs';
import {checkout} from './market-client.mjs';
const status=document.querySelector('#run-status');let runtime,rpcTimes=[];
function rights(grant){let panel=document.querySelector('#app-rights');if(!panel){panel=document.createElement('details');panel.id='app-rights';panel.className='app-rights';document.querySelector('#app-runtime').after(panel);}panel.replaceChildren();const title=document.createElement('summary'),copy=document.createElement('p');title.textContent=grant?grant.name+' · '+grant.licensor.name:'Original edition · no explicit app license';copy.textContent=grant?grant.summary:'The original publication did not include a separate reuse grant. Publishing platform source under MIT does not license this app.';panel.append(title,copy);if(grant){const terms=document.createElement('pre');terms.textContent=grant.termsText+'\n\nLicensor: '+grant.licensor.name+' ('+grant.licensor.id+')\nTerms hash: '+grant.termsHash;panel.append(terms);}const link=document.createElement('a');link.href='/app-licenses';link.textContent='App rights explained ↗';panel.append(link);}

async function openPublished(){
try{
 const params=new URL(location.href).searchParams,example=params.get('example');let data;
 if(example){const app=galleryApp(example);if(example==='eth-budget')app.id='nodra-eth-budget-example';data={app,revision:1,author:nodraAuthor};document.querySelector('.private-label').textContent='Built-in example';}
 else{
  const id=params.get('id');if(!/^[a-f0-9-]{36}$/.test(id||''))throw Error('Open a published app link, or try the ETH budget example from Docs.');
  const response=await fetch('/api/public/apps/'+id,{credentials:'same-origin',cache:'no-store'});data=await response.json();
  if(response.status===402&&data.requiresPurchase){
   const item=data.listing;rights(item.license);document.querySelector('#run-name').textContent=item.name;document.title=item.name+' / NODRA';status.textContent='Paid app · '+item.priceNdra+' NDRA';document.querySelector('#published-version').textContent='Saved version '+item.revision;
   if(item.author){const byline=document.querySelector('#run-author');byline.textContent='By '+item.author.name;byline.href=item.author.url;byline.hidden=false;}
   const panel=document.createElement('section');panel.className='market-panel';const heading=document.createElement('h2');heading.textContent='A useful app. Yours to build on.';const copy=document.createElement('p');copy.textContent=item.description||'A saved app with '+item.screens+' connected screens.';const detail=document.createElement('p');detail.textContent='Buy once to run this version, download its source and Remix a separate copy. Your purchase stays in your account library.';const buy=document.createElement('button');buy.className='button lime';buy.textContent='Buy for '+item.priceNdra+' NDRA';const note=document.createElement('p');note.className='market-fine';note.textContent='100% of the app price goes directly to the author. Pay with NDRA on Robinhood Chain; gas is separate in ETH.';const library=document.createElement('a');library.href='/earn';library.textContent='Your purchases & receipts';note.append(' ',library);panel.append(heading,copy,detail,buy,note);document.querySelector('#app-runtime').replaceChildren(panel);document.querySelector('.remix-hint').textContent='The app’s source is delivered after your payment is confirmed.';
   buy.addEventListener('click',async()=>{buy.disabled=true;try{await checkout({kind:'purchase',subjectId:id,onPaid:openPublished});}catch(e){status.textContent=e.message;}finally{buy.disabled=false;}});return;
  }
  if(!response.ok)throw Error(data.error||'The published app could not be loaded.');
 }
 rights(data.app.license);const compiled=compileApplication(data.app);document.querySelector('#run-name').textContent=data.app.name;document.title=data.app.name+' / NODRA';
 if(data.author&&(data.author.id==='nodra'||/^[a-f0-9-]{36}$/.test(data.author.id))){const byline=document.querySelector('#run-author');byline.textContent='By '+data.author.name;byline.href='/author?id='+encodeURIComponent(data.author.id);byline.hidden=false;}
 document.querySelector('#published-version').textContent=(example?'Example':data.purchased?'Purchased':'Published')+' version '+data.revision;
 document.querySelector('.remix-hint').textContent='Open a copy in Build, change the screens, and save your own version.';
 runtime=mountApplication(document.querySelector('#app-runtime'),compiled,{storageKey:'nodra-public-run-'+data.app.id+':'+data.revision,onStatus:message=>{status.textContent=message;},readNetwork:async network=>{rpcTimes=rpcTimes.filter(t=>Date.now()-t<5000);if(rpcTimes.length>=3)throw Error('Wait before another RH read.');rpcTimes.push(Date.now());return readNetwork(network);}});
 const remix=document.querySelector('#remix-app');remix.hidden=false;remix.addEventListener('click',()=>{try{location.assign(handoffRemix(data.app));}catch{status.textContent='Enable browser storage to remix this app. Your running example is unchanged.';}});
 const download=document.querySelector('#download-published');download.hidden=false;download.addEventListener('click',()=>{const url=URL.createObjectURL(new Blob([standaloneApplication(compiled)],{type:'text/html'})),a=document.createElement('a');a.href=url;a.download=data.app.name.toLowerCase().replace(/[^a-z0-9]+/g,'-')+'.html';a.click();setTimeout(()=>URL.revokeObjectURL(url),1200);});
}catch(e){status.textContent='App unavailable';const p=document.createElement('p');p.className='run-loading';p.textContent=e.message;document.querySelector('#app-runtime').replaceChildren(p);}
}
await openPublished();
window.addEventListener('pagehide',()=>runtime?.stop());
