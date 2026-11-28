import {readFile,writeFile} from 'node:fs/promises';
import {parseEnv} from 'node:util';
Object.assign(process.env,parseEnv(await readFile('.env.vercel.local','utf8')));
const {getAuth}=await import('../server/auth.mjs');
const {getPool}=await import('../server/postgres.mjs');
const {getMigrations}=await import('better-auth/db/migration');
try{
 const migration=await getMigrations(getAuth().options);
 if(migration.unsafeChanges.length||migration.schemaProblems.length)throw Error('Unsafe auth schema change blocked.');
 const sql=await migration.compileMigrations();
 if(sql.trim()){try{await readFile('server/auth-schema.sql');}catch(error){if(error.code!=='ENOENT')throw error;await writeFile('server/auth-schema.sql',sql+'\n');}}
 await migration.runMigrations();
 await getPool().query(await readFile('server/schema.sql','utf8'));
 console.log('NODRA Postgres and Better Auth schema ready.');
}finally{await getPool().end();}
