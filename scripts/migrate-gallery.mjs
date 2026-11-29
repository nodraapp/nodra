import {readFile} from 'node:fs/promises';
import {parseEnv} from 'node:util';
Object.assign(process.env,parseEnv(await readFile('.env.vercel.local','utf8')));
const {getPool}=await import('../server/postgres.mjs');
const pool=getPool(),client=await pool.connect();
try{
 await client.query('BEGIN');
 await client.query("ALTER TABLE public_apps ADD COLUMN IF NOT EXISTS gallery_listed_at DOUBLE PRECISION; ALTER TABLE public_apps ADD COLUMN IF NOT EXISTS gallery_description TEXT NOT NULL DEFAULT ''; ALTER TABLE public_apps ADD COLUMN IF NOT EXISTS gallery_category TEXT NOT NULL DEFAULT 'Everyday tools'; ALTER TABLE public_apps ADD COLUMN IF NOT EXISTS gallery_screens INTEGER NOT NULL DEFAULT 0; CREATE INDEX IF NOT EXISTS public_apps_gallery_order ON public_apps(gallery_listed_at,id)");
 await client.query('COMMIT');
 console.log('Gallery schema ready: four additive publication fields and one index. Existing apps remain unlisted.');
}catch(e){await client.query('ROLLBACK');throw e;}
finally{client.release();await pool.end();}
