import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {getPool} from '../server/postgres.mjs';
import {storeBackup} from '../server/backup.mjs';
async function main(){
 const config=JSON.parse(await readFile(resolve('settings.json'),'utf8'));
 Object.assign(process.env,{DATABASE_URL:config.databaseUrl,NODRA_BACKUP_KEY:config.backupKey,NODRA_BACKUP_LOCAL:'1',NODRA_LOCAL_BACKUP_DIR:resolve('backups')});
 try{const backup=await storeBackup(),report={checkedAt:new Date().toISOString(),backup,encrypted:true,localOnly:true,externalExport:false,verified:backup.verified};await writeFile('last-run.json',JSON.stringify(report,null,2)+'\n',{mode:0o600});console.log(JSON.stringify(report));}
 finally{await getPool().end();}
}
main().catch(e=>{console.error('NODRA local backup failed:',e.code||e.name||'error');process.exitCode=1;});
