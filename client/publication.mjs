import {appLicenses} from '../shared/app-licenses.mjs';
import {ndraUnits} from '../shared/market.mjs';
import {checkout} from './market-client.mjs';
export function setupPublication({getEntry,save,api,toast}){
 const dialog=document.querySelector('#publish-dialog'),status=dialog.querySelector('[role=status]'),publish=dialog.querySelector('[data-publish=publish]'),revoke=dialog.querySelector('[data-publish=revoke]'),link=dialog.querySelector('#published-link'),open=dialog.querySelector('#published-open'),include=dialog.querySelector('#publish-data'),listed=dialog.querySelector('#publish-gallery'),description=dialog.querySelector('#gallery-description'),category=dialog.querySelector('#gallery-category'),unlist=dialog.querySelector('[data-publish=unlist]');
 let target=null,publication=null,busy=false,feeRequired=false;const access=document.querySelector('#publish-access'),price=document.querySelector('#publish-price');
 const license=dialog.querySelector('#publish-license'),grant=dialog.querySelector('#publish-grant');
 function render(){
  license.disabled=busy||!!publication;grant.disabled=busy;dialog.querySelector('#publish-grant-label').hidden=!!publication;dialog.querySelector('#publish-license-summary').textContent=publication&&!publication.license?'This edition retains its original terms. Duplicate it to choose a new license.':appLicenses[license.value]?.summary||'';
  const available=!!publication;document.querySelector('#publish-price-fields').hidden=access.value!=='paid';access.disabled=busy||!!publication;price.disabled=busy;document.querySelector('#publication-fee-note').textContent=feeRequired?'First publication: $1 in NDRA. Review the exact token amount before paying.':'No publishing payment needed for this app.'+(publication?.accessMode==='free'?' This version was shared for free. Duplicate the app to sell a separate edition.':'');
  link.value=available?new URL(publication.url,location.origin).href:'';
  dialog.querySelector('#published-actions').hidden=!available;
  open.href=available?link.value:'#';revoke.hidden=!available;
  publish.textContent=listed.checked?(available?'Update gallery app':'Publish to gallery'):(available?'Update published version':'Publish app');
  dialog.querySelector('#gallery-publish-fields').hidden=!listed.checked;description.required=listed.checked;
  unlist.hidden=!publication?.listedInGallery;
  dialog.querySelector('#published-gallery').hidden=!publication?.listedInGallery;
  for(const field of [publish,revoke,include,listed,description,category,unlist])field.disabled=busy;
 }
 async function show(){
  target=getEntry();publication=null;grant.checked=false;license.value='mit';include.checked=false;listed.checked=false;description.value='';category.value='Everyday tools';busy=true;status.textContent='Preparing your saved app…';render();dialog.showModal();
  try{
   if((target.dirty||!target.revision)&&!await save())throw Error('Save the app before publishing.');
   if(target!==getEntry())throw Error('The selected app changed. Close this dialog and try again.');
   const settings=await api('/api/apps/'+target.app.id+'/publication');publication=settings.publication;feeRequired=settings.feeRequired;document.querySelector('#market-publishing').hidden=!settings.marketEnabled;access.value=publication?.accessMode||'free';price.value=publication?.priceNdra==='0'?'':publication?.priceNdra||'';
   license.value=publication?(publication.license?.id||'legacy'):(access.value==='paid'?'nodra-commercial-remix':'mit');
   include.checked=!!publication?.includeStartingData;
   listed.checked=!!publication?.listedInGallery;description.value=publication?.galleryDescription||target.app.screens[0]?.artifact.summary?.slice(0,220)||'';category.value=publication?.galleryCategory||'Everyday tools';
   status.textContent=publication?(publication.listedInGallery?'Listed in gallery · ':'')+'Published version '+publication.revision+' · saved source version '+publication.sourceRevision:'Ready to publish a separate copy of your app.';
  }catch(e){status.textContent=e.message;target=null;}
  finally{busy=false;render();publish.disabled=!target;}
 }
 document.querySelector('#publish-app').addEventListener('click',show);
 listed.addEventListener('change',render);license.addEventListener('change',render);access.addEventListener('change',()=>{if(!publication)license.value=access.value==='paid'?'nodra-commercial-remix':'mit';render();});
 dialog.addEventListener('click',async event=>{
  const action=event.target.closest('[data-publish]')?.dataset.publish;if(!action)return;
  if(action==='close'){if(!busy)dialog.close();return;}
  if(action==='copy'){try{await navigator.clipboard.writeText(link.value);toast('Published app link copied.');}catch{link.focus();link.select();status.textContent='Copy the selected link.';}return;}
  if(busy||!target||target!==getEntry())return;
  busy=true;render();
  try{
   if(action==='publish'){
    if(listed.checked&&(!description.reportValidity()||!category.reportValidity()))return;
    if(target.dirty&&!await save())throw Error('Save the latest app before publishing.');
    if(access.value==='paid')ndraUnits(price.value);
    if(!publication&&!grant.checked)throw Error('Confirm you have the rights to grant the selected app license before paying or publishing.');
    if(feeRequired){const paid=await checkout({kind:'publication',subjectId:target.app.id});if(!paid)return;feeRequired=false;}
    const data=await api('/api/apps/'+target.app.id+'/publication',{method:'POST',body:JSON.stringify({licenseId:license.value,grantConfirmed:grant.checked,sourceRevision:target.revision,basePublicationRevision:publication?.revision||0,includeStartingData:include.checked,listedInGallery:listed.checked,galleryDescription:description.value,galleryCategory:category.value,accessMode:access.value,priceNdra:price.value})});
    publication=data.publication;status.textContent='Published version '+publication.revision+'. '+(publication.accessMode==='paid'?'Buyers can unlock this saved version with NDRA.':publication.listedInGallery?'Your app is in the gallery. Other people can open and remix this version.':'Anyone with the link can run and remix this version.');toast(publication.listedInGallery?'Your app is published in the gallery.':'Your app is published. Share its link.');
   }else if(action==='unlist'){
    const data=await api('/api/apps/'+target.app.id+'/publication',{method:'PATCH',body:JSON.stringify({basePublicationRevision:publication?.revision||0,listedInGallery:false})});publication=data.publication;listed.checked=false;status.textContent='Removed from the gallery. Your published link still works.';toast('Gallery listing removed. Your app and published link are unchanged.');
   }else if(action==='revoke'){
    await api('/api/apps/'+target.app.id+'/publication',{method:'DELETE',body:JSON.stringify({basePublicationRevision:publication?.revision||0})});const wasPaid=publication?.accessMode==='paid';publication=null;status.textContent=wasPaid?'Unpublished. New sales are stopped; buyers keep their purchased copy.':'Unpublished. The link no longer opens the app. Your private copy is saved.';toast('Published link removed.');
   }
  }catch(e){status.textContent=e.message;}
  finally{busy=false;render();}
 });
 dialog.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
}
