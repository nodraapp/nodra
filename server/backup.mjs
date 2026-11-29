import {mkdir,readdir,readFile,writeFile,unlink,stat,chmod} from 'node:fs/promises';
import path from 'node:path';
import {randomBytes,createCipheriv,createDecipheriv,createHash,randomUUID} from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';
import {getPool} from './postgres.mjs';
export const BACKUP_TABLES=['user','account','session','verification','rateLimit','app_projects','app_versions','public_apps','author_profiles','author_profile_aliases','market_wallets','market_orders','market_purchases','market_publications','ai_builds','account_recovery','workspace_links','support_tickets','ops_events'];
const ephemeral=new Set(['session','verification','rateLimit']);
const quote=x=>'"'+String(x).replace(/"/g,'""')+'"';
const stable=x=>x&&typeof x==='object'?Array.isArray(x)?x.map(stable):Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
const rowDigest=rows=>createHash('sha256').update(JSON.stringify(rows.map(x=>JSON.stringify(stable(JSON.parse(JSON.stringify(x))))).sort())).digest('hex');
export async function snapshot(pool=getPool()){
 const client=await pool.connect(),tables=[];
 try{await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  for(const name of BACKUP_TABLES){
   const columns=await client.query('SELECT a.attname AS name,pg_catalog.format_type(a.atttypid,a.atttypmod) AS type,a.attnotnull AS "notNull",pg_get_expr(d.adbin,d.adrelid) AS "default" FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum WHERE n.nspname=\'public\' AND c.relname=$1 AND a.attnum>0 AND NOT a.attisdropped ORDER BY a.attnum',[name]);
   if(!columns.rowCount)continue;
   const constraints=await client.query('SELECT conname AS name,contype AS type,pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE conrelid=$1::regclass',[quote(name)]),rows=ephemeral.has(name)?[]:(await client.query('SELECT * FROM '+quote(name))).rows;
   if(name==='account')for(const row of rows)for(const field of ['accessToken','refreshToken','idToken','accessTokenExpiresAt','refreshTokenExpiresAt'])if(field in row)row[field]=null;
   const indexes=await client.query('SELECT indexdef FROM pg_indexes WHERE schemaname=\'public\' AND tablename=$1 AND indexname NOT IN (SELECT c.relname FROM pg_constraint k JOIN pg_class c ON c.oid=k.conindid WHERE k.conrelid=$2::regclass)',[name,quote(name)]);
   tables.push({name,columns:columns.rows,constraints:constraints.rows,indexes:indexes.rows.map(i=>i.indexdef),rows:JSON.parse(JSON.stringify(rows)),sha256:rowDigest(rows)});
  }await client.query('COMMIT');return {format:'nodra.backup.v1',createdAt:new Date().toISOString(),tables};
 }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
}
function key(){const value=Buffer.from(process.env.NODRA_BACKUP_KEY||'','base64');if(value.length!==32)throw Error('Backup encryption key is not configured.');return value;}
export function encryptSnapshot(value){const raw=Buffer.from(JSON.stringify(value));if(raw.length>25000000)throw Error('Backup exceeds the 25 MB safety limit.');const nonce=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key(),nonce),body=Buffer.concat([cipher.update(gzipSync(raw)),cipher.final()]);return {format:'nodra.encrypted.v1',nonce:nonce.toString('base64'),tag:cipher.getAuthTag().toString('base64'),body:body.toString('base64'),sha256:createHash('sha256').update(raw).digest('hex')};}
export function decryptSnapshot(value){if(value.format!=='nodra.encrypted.v1')throw Error('Choose a NODRA encrypted backup.');const decipher=createDecipheriv('aes-256-gcm',key(),Buffer.from(value.nonce,'base64'));decipher.setAuthTag(Buffer.from(value.tag,'base64'));const raw=gunzipSync(Buffer.concat([decipher.update(Buffer.from(value.body,'base64')),decipher.final()]),{maxOutputLength:25000000});if(createHash('sha256').update(raw).digest('hex')!==value.sha256)throw Error('Backup digest mismatch.');return JSON.parse(raw);}
const directory=()=>path.resolve(process.env.NODRA_LOCAL_BACKUP_DIR||'.sites-runtime/backups');
function requireLocal(){if(process.env.NODRA_BACKUP_LOCAL!=='1')throw Error('Backups are stored only on the owner computer. Run the local backup command.');}
export async function storeBackup(){
 requireLocal();const value=await snapshot(),encrypted=encryptSnapshot(value),id=randomUUID(),folder=directory();
 await mkdir(folder,{recursive:true,mode:0o700});await chmod(folder,0o700);const file=path.join(folder,id+'.nodra.enc.json');await writeFile(file,JSON.stringify(encrypted),{mode:0o600});await chmod(file,0o600);
 const result={id,createdAt:value.createdAt,sha256:encrypted.sha256,tables:value.tables.length,rows:value.tables.reduce((n,t)=>n+t.rows.length,0)};
 const verified=await verifyRestore(encrypted);
 await getPool().query('INSERT INTO ops_events(id,level,kind,message,created_at) VALUES($1,$2,$3,$4,$5)',[id,'info','local_backup',JSON.stringify({...result,verified:true,location:'local'}),Date.now()]);
 const files=await Promise.all((await readdir(folder)).filter(n=>/^[a-f0-9-]{36}\.nodra\.enc\.json$/.test(n)).map(async name=>({name,time:(await stat(path.join(folder,name))).mtimeMs})));
 for(const old of files.sort((a,b)=>b.time-a.time).slice(7))await unlink(path.join(folder,old.name));
 return {...result,verified:verified.verified,location:'local'};
}
export async function listBackups(){const rows=(await getPool().query('SELECT message FROM ops_events WHERE kind=\'local_backup\' ORDER BY created_at DESC LIMIT 7')).rows;return rows.map(r=>{const b=JSON.parse(r.message);return {id:b.id,created_at:b.createdAt,sha256:b.sha256,table_count:b.tables,row_count:b.rows,location:'local',verified:b.verified};});}
export async function readBackup(id){requireLocal();if(!/^[a-f0-9-]{36}$/.test(id))throw Error('Invalid backup ID.');return JSON.parse(await readFile(path.join(directory(),id+'.nodra.enc.json'),'utf8'));}
export async function closeBackupPool(){}
export async function verifyRestore(encrypted,pool=getPool(),{applyEmpty=false}={}){
 const value=decryptSnapshot(encrypted);if(value.format!=='nodra.backup.v1'||!Array.isArray(value.tables))throw Error('Invalid snapshot.');
 const schema=applyEmpty?'public':'nodra_restore_'+randomBytes(6).toString('hex'),client=await pool.connect(),verified=[];
 try{await client.query('BEGIN');if(applyEmpty){const exists=await client.query('SELECT count(*) AS count FROM information_schema.tables WHERE table_schema=\'public\' AND table_name=ANY($1)',[BACKUP_TABLES]);if(Number(exists.rows[0].count))throw Error('Apply is allowed only into an empty destination database.');}else await client.query('CREATE SCHEMA '+quote(schema));await client.query('SET LOCAL search_path TO '+quote(schema)+',public');
  for(const t of value.tables){if(!BACKUP_TABLES.includes(t.name)||!Array.isArray(t.columns)||!Array.isArray(t.rows))throw Error('Unexpected backup table.');const columns=t.columns.map(c=>quote(c.name)+' '+c.type+(c.default?' DEFAULT '+c.default:'')+(c.notNull?' NOT NULL':''));await client.query('CREATE TABLE '+quote(schema)+'.'+quote(t.name)+' ('+columns.join(',')+')');if(t.rows.length)await client.query('INSERT INTO '+quote(schema)+'.'+quote(t.name)+' SELECT * FROM json_populate_recordset(NULL::'+quote(schema)+'.'+quote(t.name)+',$1::json)',[JSON.stringify(t.rows)]);}
  for(const t of value.tables){for(const c of t.constraints||[])await client.query('ALTER TABLE '+quote(schema)+'.'+quote(t.name)+' ADD CONSTRAINT '+quote(c.name)+' '+c.definition.replace(/REFERENCES public\./g,'REFERENCES '+quote(schema)+'.'));for(const index of t.indexes||[])await client.query(index.replace(/public\./g,quote(schema)+'.'));const rows=(await client.query('SELECT * FROM '+quote(schema)+'.'+quote(t.name))).rows;if(rowDigest(rows)!==t.sha256)throw Error('Restored data differs in '+t.name);verified.push({table:t.name,rows:rows.length});}
  await client.query(applyEmpty?'COMMIT':'ROLLBACK');return {verified:true,productionChanged:false,appliedToEmptyDestination:applyEmpty,tables:verified,sourceCreatedAt:value.createdAt};
 }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
}
