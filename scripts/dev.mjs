import {createServer} from 'node:http';
import {readFile,readdir,mkdir} from 'node:fs/promises';
import {DatabaseSync,d1Adapter} from './local-db.mjs';
import {spawnSync} from 'node:child_process';
const built=spawnSync(process.execPath,['scripts/build.mjs'],{stdio:'inherit'});if(built.status)process.exit(built.status);
await mkdir('.sites-runtime',{recursive:true});
const db=new DatabaseSync('.sites-runtime/preview.sqlite');
db.exec('CREATE TABLE IF NOT EXISTS local_migrations (name TEXT PRIMARY KEY)');
for(const name of (await readdir('drizzle')).filter(x=>x.endsWith('.sql')).sort())if(!db.prepare('SELECT name FROM local_migrations WHERE name=?').get(name)){
  db.exec(await readFile('drizzle/'+name,'utf8'));db.prepare('INSERT INTO local_migrations(name) VALUES (?)').run(name);
}
const env={DB:d1Adapter(db)};
try{for(const line of (await readFile('.env.local','utf8')).split('\n')){const m=line.match(/^([A-Z0-9_]+)=(.*)$/);if(m)env[m[1]]=m[2].trim().replace(/^['"]|['"]$/g,'');}}catch{}
const worker=(await import('../dist/server/index.js')).default;
const server=createServer(async(req,res)=>{
  try{
    const body=[];for await(const part of req)body.push(part);
    const headers=new Headers(req.headers);headers.set('oai-authenticated-user-id','local-nodecraft-owner');
    const request=new Request('http://127.0.0.1:8768'+req.url,{method:req.method,headers,...(!['GET','HEAD'].includes(req.method)?{body:Buffer.concat(body)}:{})});
    const response=await worker.fetch(request,env);res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
  }catch{res.writeHead(500,{'content-type':'application/json'});res.end('{"error":"Local preview request failed."}');}
});
server.listen(8768,'127.0.0.1',()=>console.log('NODRA local preview: http://127.0.0.1:8768'));
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>server.close(()=>{db.close();process.exit(0);}));
