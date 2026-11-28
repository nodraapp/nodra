import {createHmac} from 'node:crypto';
export function clientKey(request){const ip=request.headers.get('x-vercel-forwarded-for')?.split(',')[0].trim()||'unknown';return createHmac('sha256',process.env.BETTER_AUTH_SECRET).update('nodra-client:'+ip).digest('hex');}
export async function takeLimit(db,id,max,seconds){
 const now=Date.now(),until=now+seconds*1000;
 const r=await db.prepare('INSERT INTO request_limits(id,count,reset_at) VALUES(?,1,?) ON CONFLICT(id) DO UPDATE SET count=CASE WHEN request_limits.reset_at<=? THEN 1 ELSE request_limits.count+1 END,reset_at=CASE WHEN request_limits.reset_at<=? THEN ? ELSE request_limits.reset_at END RETURNING count,reset_at').bind(id,until,now,now,until).first();
 return {allowed:Number(r.count)<=max,retryAfter:Math.max(1,Math.ceil((r.reset_at-now)/1000))};
}
export const rateResponse=limit=>Response.json({error:'Too many requests. Please wait before trying again.',retryAfter:limit.retryAfter},{status:429,headers:{'retry-after':String(limit.retryAfter),'cache-control':'no-store'}});
