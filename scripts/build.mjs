import {build} from 'esbuild';
import {cp,mkdir,readFile,readdir,writeFile,rm} from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {NDRA} from '../shared/token.mjs';
const root=process.cwd();
await rm('dist',{recursive:true,force:true});
await mkdir('dist/client',{recursive:true});await mkdir('dist/server',{recursive:true});await mkdir('dist/.openai',{recursive:true});await mkdir('.sites-runtime',{recursive:true});
await cp('client','dist/client',{recursive:true});
const sourceHash=createHash('sha256');
async function hashSources(dir){for(const e of (await readdir(dir,{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))){const p=path.join(dir,e.name);if(e.isDirectory()){if(e.name!=='assets')await hashSources(p);}else if(/\.(mjs|js|html|css|ts|sql)$/.test(e.name)){sourceHash.update(p);sourceHash.update(await readFile(p));}}}
for(const dir of ['client','shared','worker','server','api','db','drizzle'])await hashSources(dir);
await writeFile('dist/client/verification.json',JSON.stringify({application:'NODRA',canonicalUrl:'https://www.nodraapp.xyz',sourceSha256:sourceHash.digest('hex'),builtAt:new Date().toISOString(),example:'/share?example=eth-budget',gallery:'/gallery',documentation:'/docs',status:'/api/health',execution:'Browser HTML/CSS/JavaScript with a sandboxed screen runtime',storage:'Private guest or signed-in account apps and opt-in public snapshots in Postgres on Vercel; workspace drafts and runtime inputs stay on the device',chainFeatures:'Public RH reads, ETH budget calculations and NDRA app marketplace with direct author payments',appRights:'/app-licenses',roadmap:'/roadmap',usage:'/usage',sourceRepository:'https://github.com/nodraapp/nodra',socialProfile:'https://x.com/nodraapp',tokenSymbol:NDRA.symbol,tokenContract:NDRA.contract,tokenPage:NDRA.pons,burnTransaction:NDRA.burnUrl,thirdPartyAudit:null},null,2)+'\n');
await build({entryPoints:['client/artifact.mjs'],outfile:'dist/client/artifact.mjs',bundle:true,format:'esm',target:'es2022'});
for(const name of ['build-page','run-page','share-page','gallery-page','token-links','author-page','profile-page','earn-page','product-pages'])await build({entryPoints:['client/'+name+'.mjs'],outfile:'dist/client/'+name+'.mjs',bundle:true,format:'esm',target:'es2022'});
const types={'.html':'text/html;charset=utf-8','.css':'text/css;charset=utf-8','.mjs':'text/javascript;charset=utf-8','.js':'text/javascript;charset=utf-8','.json':'application/json;charset=utf-8','.txt':'text/plain;charset=utf-8','.xml':'application/xml;charset=utf-8','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml'};
const assets={};
async function walk(dir){for(const e of await readdir(dir,{withFileTypes:true})){if(e.name.startsWith('.'))continue;const p=path.join(dir,e.name);if(e.isDirectory())await walk(p);else assets['/'+path.relative(path.join(root,'dist/client'),path.resolve(p)).split(path.sep).join('/')]={type:types[path.extname(p)]||'application/octet-stream',body:(await readFile(p)).toString('base64')};}}
await walk('dist/client');
await writeFile('.sites-runtime/assets.generated.mjs','export const assets='+JSON.stringify(assets)+';\n');
await build({entryPoints:['worker/index.mjs'],outfile:'dist/server/index.js',bundle:true,format:'esm',platform:'browser',target:'es2022'});
try{await cp('.openai/hosting.json','dist/.openai/hosting.json');}catch(error){if(error.code!=='ENOENT')throw error;}
const worker=await import(path.join(root,'dist/server/index.js')+'?verify='+Date.now());
const response=await worker.default.fetch(new Request('https://preview.test/'),{});
if(response.status!==200||!(await response.text()).includes('<title>NODRA'))throw Error('Built Worker did not serve the app.');
console.log('Worker built and static app verified. No local secrets included.');
