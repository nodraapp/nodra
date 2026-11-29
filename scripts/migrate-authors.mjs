import {readFile} from 'node:fs/promises';
import {parseEnv} from 'node:util';
import {randomUUID} from 'node:crypto';
Object.assign(process.env,parseEnv(await readFile('.env.vercel.local','utf8')));
const {getPool}=await import('../server/postgres.mjs');const pool=getPool(),client=await pool.connect();
try{
 await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock(46630001)');
 await client.query("CREATE TABLE IF NOT EXISTS author_profiles (owner TEXT PRIMARY KEY,id TEXT NOT NULL,display_name TEXT NOT NULL,bio TEXT NOT NULL DEFAULT '',revision INTEGER NOT NULL DEFAULT 1,created_at DOUBLE PRECISION NOT NULL,updated_at DOUBLE PRECISION NOT NULL); CREATE UNIQUE INDEX IF NOT EXISTS author_profiles_public_id ON author_profiles(id); CREATE TABLE IF NOT EXISTS author_profile_aliases (alias_id TEXT PRIMARY KEY,author_id TEXT NOT NULL); CREATE INDEX IF NOT EXISTS author_aliases_target ON author_profile_aliases(author_id)");
 const owners=(await client.query('SELECT DISTINCT owner FROM public_apps')).rows;let created=0;
 for(const row of owners){const id=randomUUID(),now=Date.now();const r=await client.query("INSERT INTO author_profiles(owner,id,display_name,bio,revision,created_at,updated_at) VALUES($1,$2,$3,'',1,$4,$4) ON CONFLICT(owner) DO NOTHING",[row.owner,id,'Maker '+id.slice(0,6),now]);created+=r.rowCount;}
 await client.query('COMMIT');console.log(JSON.stringify({schema:'Author profiles and profile URL aliases ready',existingCreatorsPrepared:created,privateAccountFieldsPublished:false}));
}catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();await pool.end();}
