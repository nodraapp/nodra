export function setupPublication({getEntry,save,api,toast}){
 const dialog=document.querySelector('#publish-dialog'),status=dialog.querySelector('[role=status]'),publish=dialog.querySelector('[data-publish=publish]'),revoke=dialog.querySelector('[data-publish=revoke]'),link=dialog.querySelector('#published-link'),open=dialog.querySelector('#published-open'),include=dialog.querySelector('#publish-data');
 let target=null,publication=null,busy=false;
 function render(){
  const available=!!publication;
  link.value=available?new URL(publication.url,location.origin).href:'';
  dialog.querySelector('#published-actions').hidden=!available;
  open.href=available?link.value:'#';revoke.hidden=!available;
  publish.textContent=available?'Update published version':'Publish app';
  publish.disabled=busy;revoke.disabled=busy;include.disabled=busy;
 }
 async function show(){
  target=getEntry();publication=null;include.checked=false;busy=true;status.textContent='Preparing your saved app…';render();dialog.showModal();
  try{
   if((target.dirty||!target.revision)&&!await save())throw Error('Save the app before publishing.');
   if(target!==getEntry())throw Error('The selected app changed. Close this dialog and try again.');
   publication=(await api('/api/apps/'+target.app.id+'/publication')).publication;
   include.checked=!!publication?.includeStartingData;
   status.textContent=publication?'Published version '+publication.revision+' · saved source version '+publication.sourceRevision:'Ready to publish a separate copy of your app.';
  }catch(e){status.textContent=e.message;target=null;}
  finally{busy=false;render();publish.disabled=!target;}
 }
 document.querySelector('#publish-app').addEventListener('click',show);
 dialog.addEventListener('click',async event=>{
  const action=event.target.closest('[data-publish]')?.dataset.publish;if(!action)return;
  if(action==='close'){if(!busy)dialog.close();return;}
  if(action==='copy'){try{await navigator.clipboard.writeText(link.value);toast('Published app link copied.');}catch{link.focus();link.select();status.textContent='Copy the selected link.';}return;}
  if(busy||!target||target!==getEntry())return;
  busy=true;render();
  try{
   if(action==='publish'){
    if(target.dirty&&!await save())throw Error('Save the latest app before publishing.');
    const data=await api('/api/apps/'+target.app.id+'/publication',{method:'POST',body:JSON.stringify({sourceRevision:target.revision,basePublicationRevision:publication?.revision||0,includeStartingData:include.checked})});
    publication=data.publication;status.textContent='Published version '+publication.revision+'. Anyone with the link can run this version.';toast('Your app is published. Share its link.');
   }else if(action==='revoke'){
    await api('/api/apps/'+target.app.id+'/publication',{method:'DELETE',body:JSON.stringify({basePublicationRevision:publication?.revision||0})});publication=null;status.textContent='Unpublished. The link no longer opens the app. Your private copy is saved.';toast('Published link removed.');
   }
  }catch(e){status.textContent=e.message;}
  finally{busy=false;render();}
 });
 dialog.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
}
