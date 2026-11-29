import {NDRA} from '../shared/token.mjs';
const external=(text,url)=>{const a=document.createElement('a');a.textContent=text;a.href=url;a.target='_blank';a.rel='noopener noreferrer';return a;};
document.querySelectorAll('.nodra-community').forEach(nav=>{
 nav.querySelector('.project-ticker')?.replaceWith(Object.assign(external('$NDRA on Pons',NDRA.pons),{className:'project-ticker'}));
 nav.append(external('Burn transaction',NDRA.burnUrl));
 const copy=document.createElement('button');copy.type='button';copy.className='token-copy';copy.dataset.copyCa='';copy.textContent='Copy CA';copy.title=NDRA.contract;copy.setAttribute('aria-label','Copy NDRA contract address');nav.append(copy);
});
document.querySelectorAll('[data-token-contract]').forEach(el=>el.textContent=NDRA.contract);
document.querySelectorAll('[data-token-pons]').forEach(el=>el.href=NDRA.pons);
document.querySelectorAll('[data-token-burn]').forEach(el=>el.href=NDRA.burnUrl);
const status=document.createElement('span');status.className='token-copy-status';status.setAttribute('role','status');status.setAttribute('aria-live','polite');document.body.append(status);let timer;
document.addEventListener('click',async event=>{const button=event.target.closest('[data-copy-ca]');if(!button)return;
 const fallback=()=>{const field=document.createElement('input');field.value=NDRA.contract;field.readOnly=true;field.style.cssText='position:fixed;top:0;left:0;opacity:0';document.body.append(field);field.select();let ok=false;try{ok=document.execCommand('copy');}catch{}field.remove();button.focus();return ok;};
 let copied=false;try{if(!navigator.clipboard?.writeText)throw Error();await navigator.clipboard.writeText(NDRA.contract);copied=true;}catch{copied=fallback();}
 if(copied){status.textContent='NDRA contract address copied';button.textContent='CA copied';setTimeout(()=>button.textContent='Copy CA',2200);}else{status.textContent='Select and copy the contract address below.';const field=document.createElement('input');field.value=NDRA.contract;field.readOnly=true;field.setAttribute('aria-label','NDRA contract address to copy');status.append(field);field.focus();field.select();}
 status.classList.add('visible');clearTimeout(timer);timer=setTimeout(()=>status.classList.remove('visible'),5500);
});
