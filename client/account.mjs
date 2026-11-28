const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export async function accountApi(path,body){const response=await fetch(path,{method:body?'POST':'GET',headers:{'content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});let data;try{data=await response.json();}catch{throw Error('The account service is unavailable.');}if(!response.ok)throw Error(data.message||data.error||'Account action failed.');return data;}
export function installAccountUi(platform,note){
 const style=document.createElement('link');style.rel='stylesheet';style.href='/account.css';document.head.append(style);
 const dialog=document.createElement('dialog');dialog.id='account-dialog';dialog.setAttribute('aria-label','NODRA account');document.body.append(dialog);
 const button=document.createElement('button');button.className='account-open';button.textContent=platform.anonymous?'Save account / Sign in':'Account';note.append(' · ',button);
 let mode=platform.anonymous?'signup':'account',busy=false,kit=null;
 function render(){
  const forms=mode==='account'?'<p>Signed in as <strong>'+esc(platform.email)+'</strong>. Your saved apps are available on other devices.</p><label>Current password<input name="password" type="password" autocomplete="current-password" minlength="12" required></label><button class="primary" type="submit">Create new Recovery Kit</button><p class="account-small">Creating a new kit replaces the previous recovery code.</p><button type="button" data-account="signout">Sign out</button>':mode==='recover'?'<p>Use the latest Recovery Kit you saved. This replaces the password and signs out previous sessions.</p><label>Email<input name="email" type="email" autocomplete="username" required></label><label>Recovery code<input name="recoveryCode" autocomplete="off" required minlength="43" maxlength="43"></label><label>New password<input name="newPassword" type="password" autocomplete="new-password" minlength="12" maxlength="128" required></label><button type="submit" class="primary">Recover account</button>':'<p>'+(mode==='signup'?'Keep your apps across devices. Your saved guest apps will move into this account. Workspace drafts stay on this device.':'Sign in to open your saved apps on this device.')+'</p>'+(mode==='signup'?'<label>Name<input name="name" autocomplete="name" maxlength="80" required></label>':'')+'<label>Email<input name="email" type="email" autocomplete="username" required></label><label>Password<input name="password" type="password" autocomplete="'+(mode==='signup'?'new-password':'current-password')+'" minlength="12" maxlength="128" required></label><button type="submit" class="primary">'+(mode==='signup'?'Create account':'Sign in')+'</button>';
  dialog.innerHTML='<div class="guide-heading"><h2>'+({signup:'Keep your workspace.',signin:'Welcome back.',recover:'Recover your account.',account:'Your account.'}[mode])+'</h2><button type="button" data-account="close" aria-label="Close account">Close</button></div><form id="account-form">'+forms+'</form><p id="account-status" role="status" aria-live="polite"></p><div id="recovery-kit" hidden><h3>Save your Recovery Kit.</h3><p>Keep this file somewhere private. Its single-use code restores access if you forget the password. We do not send email reset links.</p><textarea id="recovery-kit-source" aria-label="Recovery Kit" readonly></textarea><button class="primary" data-account="download-kit">Download Recovery Kit</button><button data-account="continue">I saved it — continue</button></div><div class="account-links">'+(mode!=='account'?'<button data-account="signup">Create account</button><button data-account="signin">Sign in</button><button data-account="recover">Use Recovery Kit</button>':'')+'<a href="/support">Support</a></div>';
 }
 function showKit(data){kit='NODRA Recovery Kit\nWebsite: '+location.origin+'\nEmail: '+data.email+'\nRecovery code: '+data.recoveryCode+'\n\nThis code is private and single-use. Recovery replaces it with a new kit.\n';dialog.querySelector('#account-form').hidden=true;dialog.querySelector('.account-links').hidden=true;dialog.querySelector('#recovery-kit').hidden=false;dialog.querySelector('#recovery-kit-source').value=kit;}
 button.addEventListener('click',()=>{render();dialog.showModal();});
 dialog.addEventListener('click',async event=>{const action=event.target.closest('[data-account]')?.dataset.account;if(!action||busy)return;
  if(action==='close'){dialog.close();return;}
  if(['signup','signin','recover'].includes(action)){mode=action;render();return;}
  if(action==='continue'){location.reload();return;}
  if(action==='download-kit'){const url=URL.createObjectURL(new Blob([kit],{type:'text/plain'})),a=document.createElement('a');a.href=url;a.download='NODRA-Recovery-Kit.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),1200);return;}
  if(action==='signout'){busy=true;try{await accountApi('/api/auth/sign-out',{});location.reload();}catch(e){dialog.querySelector('#account-status').textContent=e.message;busy=false;}}
 });
 dialog.addEventListener('submit',async event=>{event.preventDefault();if(busy)return;busy=true;const data=Object.fromEntries(new FormData(event.target)),status=dialog.querySelector('#account-status'),submit=event.target.querySelector('[type=submit]');submit.disabled=true;status.textContent='Working…';
  try{
   if(mode==='signup'){await accountApi('/api/auth/sign-up/email',data);const result=await accountApi('/api/account/recovery/new',{password:data.password});showKit(result);status.textContent='Account created. Save your recovery file before continuing.';}
   else if(mode==='signin'){await accountApi('/api/auth/sign-in/email',data);location.reload();}
   else if(mode==='recover'){showKit(await accountApi('/api/account/recover',data));status.textContent='Password reset. Save your replacement kit, continue, then sign in with the new password.';}
   else{showKit(await accountApi('/api/account/recovery/new',data));status.textContent='Save the replacement kit. Your old code no longer works.';}
  }catch(e){status.textContent=e.message;}
  finally{busy=false;submit.disabled=false;}
 });
}
export function migrateBrowserWorkspace(platform){
 for(const owner of platform.linkedFrom||[])for(const name of ['nodecraft-rh-workspace-v1','nodra-apps-v1'])try{
  const from=name+':'+owner,to=name+':'+platform.userId,raw=localStorage.getItem(from);if(!raw)continue;
  const incoming=JSON.parse(raw),existing=JSON.parse(localStorage.getItem(to)||'null');if(!existing){localStorage.setItem(to,raw);continue;}
  for(const field of ['projects','archived','entries'])if(Array.isArray(incoming[field])){const all=new Map((existing[field]||[]).map(x=>[x.id||x.app?.id,x]));for(const item of incoming[field])if(!all.has(item.id||item.app?.id))all.set(item.id||item.app?.id,item);existing[field]=[...all.values()];}
  localStorage.setItem(to,JSON.stringify(existing));
 }catch{}
}
