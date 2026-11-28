document.documentElement.dataset.nodraBoot='loading';
let message;
function hint(){if(!message){message=document.createElement('p');message.className='guest-workspace-note';message.setAttribute('role','status');message.style.cssText='margin:0;padding:8px 18px;background:#eef1ff;color:#384770;font:12px system-ui;text-align:center';document.body.prepend(message);}message.textContent='Opening your workspace…';}
document.addEventListener('DOMContentLoaded',()=>{if(document.documentElement.dataset.nodraBoot==='loading')hint();});
document.addEventListener('click',event=>{if(document.documentElement.dataset.nodraBoot==='loading'&&event.target.closest('button')&&!event.target.closest('.theme-toggle,#crystal-motion')){event.preventDefault();event.stopImmediatePropagation();hint();}},true);
document.addEventListener('submit',event=>{if(document.documentElement.dataset.nodraBoot==='loading'){event.preventDefault();event.stopImmediatePropagation();hint();}},true);
window.addEventListener('nodra-ready',()=>{document.documentElement.dataset.nodraBoot='ready';message?.remove();});
setTimeout(()=>{if(document.documentElement.dataset.nodraBoot==='loading'){hint();message.textContent='The workspace is taking longer to open. Reload to retry; saved requests and drafts are kept.';}},15000);
