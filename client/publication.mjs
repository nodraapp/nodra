export function setupPublication({getEntry,save,api,toast}){
 const dialog=document.querySelector('#publish-dialog'),status=dialog.querySelector('[role=status]'),publish=dialog.querySelector('[data-publish=publish]'),revoke=dialog.querySelector('[data-publish=revoke]'),link=dialog.querySelector('#published-link'),open=dialog.querySelector('#published-open'),include=dialog.querySelector('#publish-data'),listed=dialog.querySelector('#publish-gallery'),description=dialog.querySelector('#gallery-description'),category=dialog.querySelector('#gallery-category'),unlist=dialog.querySelector('[data-publish=unlist]');
 let target=null,publication=null,busy=false;
 function render(){
  const available=!!publication;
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
  target=getEntry();publication=null;include.checked=false;listed.checked=false;description.value='';category.value='Everyday tools';busy=true;status.textContent='Preparing your saved app…';render();dialog.showModal();
  try{
   if((target.dirty||!target.revision)&&!await save())throw Error('Save the app before publishing.');
   if(target!==getEntry())throw Error('The selected app changed. Close this dialog and try again.');
   publication=(await api('/api/apps/'+target.app.id+'/publication')).publication;
   include.checked=!!publication?.includeStartingData;
   listed.checked=!!publication?.listedInGallery;description.value=publication?.galleryDescription||target.app.screens[0]?.artifact.summary?.slice(0,220)||'';category.value=publication?.galleryCategory||'Everyday tools';
   status.textContent=publication?(publication.listedInGallery?'Listed in gallery · ':'')+'Published version '+publication.revision+' · saved source version '+publication.sourceRevision:'Ready to publish a separate copy of your app.';
  }catch(e){status.textContent=e.message;target=null;}
  finally{busy=false;render();publish.disabled=!target;}
 }
 document.querySelector('#publish-app').addEventListener('click',show);
 listed.addEventListener('change',render);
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
    const data=await api('/api/apps/'+target.app.id+'/publication',{method:'POST',body:JSON.stringify({sourceRevision:target.revision,basePublicationRevision:publication?.revision||0,includeStartingData:include.checked,listedInGallery:listed.checked,galleryDescription:description.value,galleryCategory:category.value})});
    publication=data.publication;status.textContent='Published version '+publication.revision+'. '+(publication.listedInGallery?'Your app is in the gallery. Other people can open and remix this version.':'Anyone with the link can run and remix this version.');toast(publication.listedInGallery?'Your app is published in the gallery.':'Your app is published. Share its link.');
   }else if(action==='unlist'){
    const data=await api('/api/apps/'+target.app.id+'/publication',{method:'PATCH',body:JSON.stringify({basePublicationRevision:publication?.revision||0,listedInGallery:false})});publication=data.publication;listed.checked=false;status.textContent='Removed from the gallery. Your published link still works.';toast('Gallery listing removed. Your app and published link are unchanged.');
   }else if(action==='revoke'){
    await api('/api/apps/'+target.app.id+'/publication',{method:'DELETE',body:JSON.stringify({basePublicationRevision:publication?.revision||0})});publication=null;status.textContent='Unpublished. The link no longer opens the app. Your private copy is saved.';toast('Published link removed.');
   }
  }catch(e){status.textContent=e.message;}
  finally{busy=false;render();}
 });
 dialog.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
}
