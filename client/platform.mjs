import {installAccountUi,migrateBrowserWorkspace} from './account.mjs';
export const platform=await initialize();
export function storageKey(name){return name+(platform.userId?':'+platform.userId:platform.error?':offline':'');}
async function initialize(){
 try{
  const response=await fetch('/api/platform',{cache:'no-store'});
  if(response.status===404)return {platform:'sites'};
  const data=await response.json();if(data.platform!=='vercel')return {platform:'sites'};
  if(!data.userId){
   const signIn=await fetch('/api/auth/sign-in/anonymous',{method:'POST',headers:{'content-type':'application/json'},body:'{}'});
   if(!signIn.ok)throw Error('Guest workspace could not be opened. Reload to retry.');
   const verified=await fetch('/api/platform',{cache:'no-store'});Object.assign(data,await verified.json());
   if(!data.userId)throw Error('Enable cookies to save your guest workspace.');
  }
  migrateBrowserWorkspace(data);
  const note=document.createElement('p');note.className='guest-workspace-note';note.textContent=data.anonymous?'Guest workspace · Save an account to keep your apps across devices.':'Your workspace · '+data.name;
  note.style.cssText='margin:0;padding:7px 18px;background:#eef1ff;color:#384770;font:12px/1.45 system-ui;text-align:center';
  document.body.prepend(note);
  installAccountUi(data,note);
  document.querySelectorAll('.private-label').forEach(el=>el.textContent=data.anonymous?'Guest workspace':'Your workspace');
  document.querySelectorAll('.reference-label').forEach(el=>el.textContent='Public beta');
  return data;
 }catch(e){
  const note=document.createElement('p');note.setAttribute('role','alert');note.textContent=e.message||'Guest workspace unavailable. Reload before saving.';note.style.cssText='padding:12px;background:#fff2e7;color:#733d15';document.body.prepend(note);
  return {platform:'vercel',error:true};
 }
}
