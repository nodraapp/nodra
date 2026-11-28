import {cp,rm} from 'node:fs/promises';
import './build.mjs';
await rm('public',{recursive:true,force:true});
await cp('dist/client','public',{recursive:true});
console.log('Vercel static bundle ready. API secrets remain server-only.');
