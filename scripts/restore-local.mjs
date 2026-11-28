import {readFile} from 'node:fs/promises';
import {parseEnv} from 'node:util';
import pg from 'pg';
Object.assign(process.env,parseEnv(await readFile('.env.vercel.local','utf8')),parseEnv(await readFile('.env.operations.local','utf8')));
process.env.NODRA_BACKUP_LOCAL='1';
const {getPool}=await import('../server/postgres.mjs'),{readBackup,verifyRestore,closeBackupPool}=await import('../server/backup.mjs');
const id=process.argv.find(x=>/^[a-f0-9-]{36}$/.test(x));if(!id)throw Error('Pass an encrypted backup ID. Default mode verifies recovery without changing production.');
let target;
try{const applyEmpty=process.argv.includes('--apply-empty');if(applyEmpty){if(!process.env.TARGET_DATABASE_URL||process.env.TARGET_DATABASE_URL===process.env.DATABASE_URL)throw Error('Set TARGET_DATABASE_URL to a separate empty database.');const url=new URL(process.env.TARGET_DATABASE_URL);url.searchParams.set('sslmode','verify-full');target=new pg.Pool({connectionString:url.href,max:1});}console.log(JSON.stringify(await verifyRestore(await readBackup(id),target||getPool(),{applyEmpty})));}finally{await target?.end();await getPool().end();await closeBackupPool();}
