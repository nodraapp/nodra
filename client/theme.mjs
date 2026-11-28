const root=document.documentElement,key='nodra-theme';
const button=document.createElement('button');button.type='button';button.className='theme-toggle';
const moon='<path d="M20 13.2A8.4 8.4 0 0 1 10.8 4 8.5 8.5 0 1 0 20 13.2Z"/>';
const sun='<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4m0-14.2-1.4 1.4M6.3 17.7l-1.4 1.4"/>';
function render(){const dark=root.dataset.theme==='dark';button.setAttribute('aria-label',dark?'Use light theme':'Use dark theme');button.title=dark?'Use light theme':'Use dark theme';button.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true">'+(dark?sun:moon)+'</svg>';document.querySelector('meta[name="theme-color"]')?.setAttribute('content',dark?'#10182b':'#2546e8');}
function apply(theme){root.dataset.theme=theme;render();window.dispatchEvent(new CustomEvent('nodra-theme-change',{detail:{theme}}));}
button.addEventListener('click',()=>{const theme=root.dataset.theme==='dark'?'light':'dark';try{localStorage.setItem(key,theme);}catch{}apply(theme);});
(document.querySelector('.header-end')||document.querySelector('.build-header nav'))?.append(button);
window.addEventListener('storage',e=>{if(e.key===key&&['light','dark'].includes(e.newValue))apply(e.newValue);});
matchMedia('(prefers-color-scheme: dark)').addEventListener('change',e=>{let saved;try{saved=localStorage.getItem(key);}catch{}if(!saved)apply(e.matches?'dark':'light');});
render();
