// Apply the saved choice before the first paint.
(() => {
 let saved;try{saved=localStorage.getItem('nodra-theme');}catch{}
 document.documentElement.dataset.theme=saved==='dark'||saved==='light'?saved:matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';
})();
