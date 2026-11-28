import {createHash,timingSafeEqual} from 'node:crypto';
import {getPool,postgresAdapter} from './postgres.mjs';
import {storeBackup,listBackups,readBackup,verifyRestore} from './backup.mjs';
import {takeLimit,rateResponse,clientKey} from './limits.mjs';
const json=(data,status=200)=>Response.json(data,{status,headers:{'cache-control':'no-store'}});
export function authorized(request,name){const token=request.headers.get('authorization')?.replace(/^Bearer /,'')||'',key=process.env[name];if(!key)return false;const hash=x=>createHash('sha256').update(x).digest();return timingSafeEqual(hash(token),hash(key));}
export async function reportEvent(level,kind,message){try{const db=postgresAdapter(getPool()),limit=await takeLimit(db,'event:'+level+':'+kind,1,300);if(!limit.allowed)return;await getPool().query('INSERT INTO ops_events(id,level,kind,message,created_at) VALUES($1,$2,$3,$4,$5)',[crypto.randomUUID(),level,kind,message.slice(0,500),Date.now()]);}catch{console.error('NODRA incident storage unavailable');}}
export async function handleOperations(request){
 const url=new URL(request.url),monitor=url.pathname==='/api/ops/monitor',maintenance=url.pathname==='/api/maintenance';
 if(maintenance)return json({error:'Backups run locally on the owner computer.'},404);
 if(!authorized(request,monitor?'NODRA_MONITOR_KEY':'NODRA_OPS_KEY'))return json({error:'Operator authorization required.'},401);

 await getPool().query('SELECT 1');
 const events=(await getPool().query('SELECT * FROM ops_events ORDER BY created_at DESC LIMIT 100')).rows;
 if(monitor){const open=events.filter(e=>e.level==='error'&&!e.acknowledged_at&&e.created_at>Date.now()-86400000);const backups=await listBackups(),age=backups[0]?Date.now()-new Date(backups[0].created_at).valueOf():Infinity,required=true,healthy=!open.length&&(!required||age<36*3600000);return json({healthy,criticalIncidents:open.length,backupRequired:required,backupFresh:age<36*3600000},healthy?200:503);}
 if(request.method==='GET')return json({events,backupEnabled:process.env.NODRA_BACKUP_LOCAL==='1',backupMode:'local',tickets:(await getPool().query('SELECT id,subject,message,context,status,reply,created_at,updated_at FROM support_tickets ORDER BY updated_at DESC LIMIT 100')).rows,backups:await listBackups()});
 if(request.method!=='POST')return json({error:'Method not allowed.'},405);
 const rate=await takeLimit(postgresAdapter(getPool()),'ops:'+clientKey(request),30,60);if(!rate.allowed)return rateResponse(rate);
 if(request.headers.get('origin')!==url.origin)return json({error:'Use NODRA Operations.'},403);
 const raw=await request.text();if(raw.length>5000)return json({error:'Request too large.'},413);let data;try{data=JSON.parse(raw);}catch{return json({error:'Invalid operation.'},400);}
 if(data.action==='acknowledge'){await getPool().query('UPDATE ops_events SET acknowledged_at=$1 WHERE id=$2',[Date.now(),data.id]);return json({ok:true});}
 if(data.action==='reply'){const reply=String(data.reply||'').trim();if(reply.length<2||reply.length>3000)return json({error:'Reply must contain 2–3,000 characters.'},400);await getPool().query('UPDATE support_tickets SET reply=$1,status=$2,updated_at=$3 WHERE id=$4',[reply,data.close?'closed':'open',Date.now(),data.id]);return json({ok:true});}
 if(data.action==='backup'){if(process.env.NODRA_BACKUP_LOCAL!=='1')return json({error:'Run the encrypted backup command on the owner computer. Backups are local only.'},409);return json({backup:await storeBackup()});}
 if(data.action==='verify-restore'){if(process.env.NODRA_BACKUP_LOCAL!=='1')return json({error:'Verify this backup on the owner computer with the local restore command.'},409);return json(await verifyRestore(await readBackup(data.id)));}
 if(data.action==='notification-test'){await reportEvent('error','notification_test','Operator-requested notification test. Acknowledge after receiving the alert.');return json({ok:true});}
 return json({error:'Unknown operation.'},400);
}
