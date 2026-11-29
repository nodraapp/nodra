import {setupGallery} from './gallery-page.mjs';
const $=s=>document.querySelector(s),id=new URL(location.href).searchParams.get('id');
try{
 if(id!=='nodra'&&!/^[a-f0-9-]{36}$/.test(id||''))throw Error('Open an author from the app gallery.');
 const response=await fetch('/api/public/authors/'+id,{credentials:'omit',cache:'no-store'}),data=await response.json();if(!response.ok)throw Error(data.error||'This author profile is unavailable.');
 const a=data.author;$('#author-name').textContent=a.name;$('#author-bio').textContent=a.bio||'Making little apps with NODRA.';$('#author-avatar').textContent=Array.from(a.name.trim())[0]?.toUpperCase()||'N';$('#author-total').textContent=a.appCount+' app'+(a.appCount===1?'':'s')+' shared in the gallery';document.title=a.name+' — NODRA author';
 if(a.id!==id)history.replaceState(null,'','/author?id='+encodeURIComponent(a.id));
 $('#author-loading').hidden=true;$('#author-apps').hidden=false;setupGallery({authorId:a.id});
 const copy=$('#copy-author');copy.hidden=false;copy.addEventListener('click',async()=>{const link=new URL(a.url,location.origin).href;try{await navigator.clipboard.writeText(link);$('#author-copy-status').textContent='Author link copied.';}catch{const field=$('#author-url');field.hidden=false;field.value=link;field.focus();field.select();let copied=false;try{copied=document.execCommand('copy');}catch{}$('#author-copy-status').textContent=copied?'Author link copied.':'Copy the selected author link.';if(copied)field.hidden=true;}});
}catch(e){$('#author-name').textContent='Author unavailable.';$('#author-bio').textContent=e.message;$('#author-loading').hidden=true;$('#author-total').textContent='';}
