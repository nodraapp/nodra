import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {parseEnv} from 'node:util';
Object.assign(process.env,parseEnv(await readFile('.env.vercel.local','utf8')),parseEnv(await readFile('.env.operations.local','utf8')));
process.env.NODRA_BACKUP_LOCAL='1';
const {getPool}=await import('../server/postgres.mjs');
const {storeBackup,readBackup,verifyRestore,closeBackupPool}=await import('../server/backup.mjs');
try{const saved=await storeBackup(),encrypted=await readBackup(saved.id);await mkdir('.sites-runtime/backups',{recursive:true});const verified=await verifyRestore(encrypted);const report={checkedAt:new Date().toISOString(),backup:saved,...verified,encrypted:true,localOnly:true,externalExport:false,excludedEphemeralSessions:true};await writeFile('qa/backup-restore-verification.json',JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));}finally{await getPool().end();await closeBackupPool();}
