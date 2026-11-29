import {readFile} from 'node:fs/promises';
import {parseEnv} from 'node:util';
Object.assign(process.env,parseEnv(await readFile('.env.vercel.local','utf8')));
const {getPool}=await import('../server/postgres.mjs');const pool=getPool(),client=await pool.connect();
try{await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock(46630001)');await client.query(await readFile('server/market-schema.sql','utf8'));const r=await client.query('INSERT INTO market_publications(owner,app_id,order_id,paid_at) SELECT owner,app_id,NULL,published_at FROM public_apps ON CONFLICT(owner,app_id) DO NOTHING');await client.query('COMMIT');console.log(JSON.stringify({schema:'NDRA app marketplace ready',existingPublicationsGrandfathered:r.rowCount,realPaymentsSent:0}));}catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();await pool.end();}
