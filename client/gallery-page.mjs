import {gallery} from '../shared/gallery-catalog.mjs';
import {nodraAuthor} from '../shared/authors.mjs';
export function setupGallery({authorId=null}={}){
const grid=document.querySelector('#gallery-grid'),search=document.querySelector('#gallery-search'),count=document.querySelector('#gallery-count'),source=document.querySelector('#gallery-source'),moreButton=document.querySelector('#gallery-load-more'),networkStatus=document.querySelector('#community-status');
const params=new URL(location.href).searchParams;
if(search)search.value=(params.get('q')||'').slice(0,80);
if(source&&['all','community','starters'].includes(params.get('source')))source.value=params.get('source');
let category='All',community=[],nextCursor=null,controller,sequence=0,timer,loading=false;
const art={budget:'<div class="mini-budget"><span>ETH budget</span><strong>0.20 <small>ETH</small></strong><div><span>20 runs</span><span>0.01 ETH / run</span></div><i></i><i></i><i></i></div>',workshop:'<div class="mini-workshop"><span>Your next workshop</span><div><b>25</b><small>people</small></div><div><b>$600</b><small>total cost</small></div><p>$24 per person</p></div>',tasks:'<div class="mini-board"><div><span>To do</span><i>Write the brief</i><i>Try an idea</i></div><div><span>Doing</span><i>Connect screens</i></div><div><span>Done</span><i>Start building</i></div></div>',csv:'<div class="mini-csv"><span>Expenses by category</span><div><small>Tools</small><i style="width:40%"></i></div><div><small>Travel</small><i style="width:60%"></i></div><div><small>Events</small><i style="width:100%"></i></div><strong>$400 <small>across 4 rows</small></strong></div>'};
function element(tag,className,text){const e=document.createElement(tag);if(className)e.className=className;if(text!==undefined)e.textContent=text;return e;}
function card(item){
 const own=!!item.community,paid=item.accessMode==='paid',article=element('article','gallery-card'),visual=element('div','gallery-art gallery-art-'+(own?'community':item.kind));visual.setAttribute('aria-hidden','true');
 if(own){const symbol=element('div','community-app-symbol',item.name.slice(0,1).toUpperCase()),flow=element('div','community-app-flow');for(let i=0;i<Math.min(item.screens,5);i++)flow.append(element('span','',''));visual.append(symbol,flow,element('span','community-app-label','Made in NODRA'));}
 else visual.innerHTML=art[item.kind];
 const body=element('div','gallery-card-body'),meta=element('p','gallery-meta',(own?'Community':'NODRA starter')+' / '+item.category+' / '+item.screens+' screens'),heading=element('h3','',item.name),description=element('p','gallery-description',item.description),features=element('p','gallery-features',own?(paid?'One-time purchase · Editable copy':'Shared by its maker · Editable source'):item.features.join(' · ')),actions=element('div','gallery-actions'),open=element('a','',own?'Open app':'Open example'),remix=element('a','button lime',paid?'Buy for '+item.priceNdra+' NDRA':'Remix');
 open.href=own?'/share?id='+item.id:'/share?example='+item.id;open.setAttribute('aria-label','Open '+item.name);
 remix.href=paid?'/share?id='+item.id:own?'/build?published='+item.id:'/build?example='+item.id;remix.setAttribute('aria-label',(paid?'Buy ':'Remix ')+item.name);
 actions.append(open,remix);body.append(meta,heading);const author=own?item.author:nodraAuthor;if(author&&(author.id==='nodra'||/^[a-f0-9-]{36}$/.test(author.id))&&typeof author.name==='string'){const byline=element('a','gallery-author','By '+author.name);byline.href='/author?id='+encodeURIComponent(author.id);body.append(byline);}body.append(description,features,actions);article.append(visual,body);return article;
}
function render(){
 const q=(search?.value||'').trim().toLowerCase(),selected=source?.value||'all';
 const starters=(selected==='community'||(authorId&&authorId!=='nodra'))?[]:gallery.filter(x=>(category==='All'||x.category===category)&&(!q||(x.name+' '+x.description+' '+x.features.join(' ')).toLowerCase().includes(q)));
 let items=[...(selected==='starters'||authorId==='nodra'?[]:community),...starters];const limit=Number(grid.dataset.galleryLimit)||0;if(limit)items=items.slice(0,limit);
 grid.replaceChildren(...items.map(card));
 if(count)count.textContent=items.length+' app'+(items.length===1?'':'s')+(nextCursor&&selected!=='starters'?' · More community apps available':'');
 if(!items.length){const empty=element('div','gallery-empty'),p=element('p','',loading?'Finding shared apps…':authorId&&!q&&category==='All'?'This author has no apps shared in the gallery yet.':selected==='community'&&!q&&category==='All'?'A little room for your first shared app.':'No apps match this search. Try another name or category.');empty.append(p);if(!authorId&&!loading&&selected==='community'&&!q){const a=element('a','plain-link','Publish your app from Build');a.href='/build';empty.append(a);}grid.append(empty);}
 if(moreButton){moreButton.hidden=!nextCursor||selected==='starters'||!!limit;moreButton.disabled=loading;}
}
async function load(more=false){
 const turn=++sequence;controller?.abort();controller=new AbortController();loading=true;if(!more){community=[];nextCursor=null;}if(networkStatus)networkStatus.textContent='Loading community apps…';render();
 if(authorId==='nodra'||source?.value==='starters'){loading=false;if(networkStatus)networkStatus.textContent='';render();return;}
 try{
  const query=new URLSearchParams({limit:'12',category,q:(search?.value||'').trim().slice(0,80)});if(more&&nextCursor)query.set('before',nextCursor);if(authorId)query.set('author',authorId);
  const response=await fetch('/api/public/gallery?'+query,{credentials:'omit',cache:'no-store',signal:controller.signal}),data=await response.json();if(!response.ok)throw Error(data.error||'Community apps could not be loaded.');if(turn!==sequence)return;
  const totals=document.querySelector('#gallery-totals');if(totals&&data.stats)totals.textContent='4 NODRA starters · '+data.stats.communityApps+' community app'+(data.stats.communityApps===1?'':'s')+' · '+data.stats.communityMakers+' publishing maker'+(data.stats.communityMakers===1?'':'s');
  const entries=(data.apps||[]).filter(x=>/^[a-f0-9-]{36}$/.test(x.id)&&typeof x.name==='string'&&typeof x.description==='string').map(x=>({...x,screens:Math.max(1,Math.min(12,Number(x.screens)||1)),community:true}));
  community=more?[...community,...entries.filter(x=>!community.some(old=>old.id===x.id))]:entries;nextCursor=data.nextCursor||null;if(networkStatus)networkStatus.textContent='';
 }catch(e){if(turn!==sequence||e.name==='AbortError')return;if(networkStatus){networkStatus.textContent=authorId?'This author’s apps could not be loaded. ':'Community apps could not be loaded. NODRA starters are still available. ';const retry=element('button','','Try again');retry.addEventListener('click',()=>load(more));networkStatus.append(retry);}}
 finally{if(turn===sequence){loading=false;render();}}
}
function changed(delay=0){clearTimeout(timer);controller?.abort();sequence++;community=[];nextCursor=null;loading=true;render();timer=setTimeout(()=>load(),delay);}
search?.addEventListener('input',()=>changed(250));source?.addEventListener('change',()=>changed());
document.querySelectorAll('[data-gallery-category]').forEach(button=>button.addEventListener('click',()=>{category=button.dataset.galleryCategory;document.querySelectorAll('[data-gallery-category]').forEach(b=>b.setAttribute('aria-pressed',String(b===button)));changed();}));
moreButton?.addEventListener('click',()=>load(true));render();load();

}
if(document.body.dataset.galleryAuto!=='false')setupGallery();
