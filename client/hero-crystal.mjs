const hero=document.querySelector('.hero');
const plate=document.querySelector('.hero-plate');
const crystal=document.querySelector('.crystal-layer');
const flow=document.querySelector('#crystal-flow');
const button=document.querySelector('#crystal-motion');

async function startCrystal(){
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let paused=reduced.matches,visible=false;
  // Keep the approved static artwork until BOTH separate layers are decoded.
  const cleanPlate=new Image();cleanPlate.src='assets/nodra-hand-plate.png';
  await Promise.all([cleanPlate.decode(),crystal.decode()]);
  function update(){
    const running=!paused&&visible&&!document.hidden;
    hero.dataset.crystalMotion=running?'running':'paused';
    if(running)flow.unpauseAnimations();else flow.pauseAnimations();
    button.setAttribute('aria-label',paused?'Play crystal animation':'Pause crystal animation');
    button.querySelector('span').textContent=paused?'Play motion':'Pause motion';
    button.querySelector('path').setAttribute('d',paused?'m6 4 8 5-8 5Z':'M6 4v10M12 4v10');
  }
  button.addEventListener('click',()=>{paused=!paused;update();});
  reduced.addEventListener('change',()=>{paused=reduced.matches;update();});
  document.addEventListener('visibilitychange',update);
  const observer=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;update();},{threshold:.01});
  observer.observe(hero);
  plate.src=cleanPlate.src;hero.classList.add('crystal-ready');button.hidden=false;update();
  window.addEventListener('pagehide',event=>{if(!event.persisted){observer.disconnect();document.removeEventListener('visibilitychange',update);}});
}

if(hero&&plate&&crystal&&flow&&button)startCrystal().catch(()=>{
  hero.classList.remove('crystal-ready');plate.src='assets/nodra-hero-c.png';button.hidden=true;
});
