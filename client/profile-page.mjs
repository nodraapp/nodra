import {platform} from './platform.mjs';
const $=s=>document.querySelector(s);let profile=null,busy=false;
async function api(options={}){const response=await fetch('/api/profile',{...options,headers:{'content-type':'application/json'},cache:'no-store'}),data=await response.json();if(!response.ok)throw Error(data.error||'Your profile could not be saved.');return data;}
function preview(){const name=$('#profile-name').value.trim();$('#profile-preview-name').textContent=name||'Your public name';$('#profile-preview-bio').textContent=$('#profile-bio').value.trim()||'A little about what you make.';$('#profile-avatar').textContent=Array.from(name)[0]?.toUpperCase()||'N';}
function links(){const saved=!!profile;$('#profile-links').hidden=!saved;if(saved){$('#profile-public-link').value=new URL(profile.url,location.origin).href;$('#view-profile').href=profile.url;}}
try{
 if(platform.error)throw Error('Open your workspace again before saving a public profile.');
 profile=(await api()).profile;if(profile){$('#profile-name').value=profile.name;$('#profile-bio').value=profile.bio;}
 links();preview();$('#profile-save').disabled=false;$('#profile-status').textContent=profile?'Your public profile is ready to edit.':'Choose the name other makers will see.';
}catch(e){$('#profile-status').textContent=e.message;}
$('#profile-name').addEventListener('input',preview);$('#profile-bio').addEventListener('input',preview);
$('#profile-form').addEventListener('submit',async event=>{event.preventDefault();if(busy)return;busy=true;$('#profile-save').disabled=true;$('#profile-status').textContent='Saving your public profile…';try{profile=(await api({method:'PUT',body:JSON.stringify({displayName:$('#profile-name').value,bio:$('#profile-bio').value,baseRevision:profile?.revision||0})})).profile;$('#profile-name').value=profile.name;$('#profile-bio').value=profile.bio;links();preview();$('#profile-status').textContent='Public profile saved. Your author links stay the same.';}catch(e){$('#profile-status').textContent=e.message;}finally{busy=false;$('#profile-save').disabled=false;}});
$('#copy-profile').addEventListener('click',async()=>{const field=$('#profile-public-link');try{await navigator.clipboard.writeText(field.value);$('#profile-status').textContent='Author link copied.';}catch{field.focus();field.select();let copied=false;try{copied=document.execCommand('copy');}catch{}$('#profile-status').textContent=copied?'Author link copied.':'Copy the selected author link.';}});
