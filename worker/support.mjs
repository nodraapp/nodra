const json=(data,status=200)=>Response.json(data,{status,headers:{'cache-control':'no-store'}});
export async function handleSupport(request,env){
 const owner=request.headers.get('oai-authenticated-user-id');if(!owner)return json({error:'Open a workspace before contacting support.'},401);
 if(request.method==='GET'){const rows=await env.DB.prepare('SELECT id,subject,message,context,status,reply,created_at,updated_at FROM support_tickets WHERE owner=? ORDER BY updated_at DESC LIMIT 30').bind(owner).all();return json({tickets:rows.results});}
 if(request.method!=='POST')return json({error:'Method not allowed.'},405);
 if(request.headers.get('origin')!==new URL(request.url).origin)return json({error:'Send feedback from NODRA.'},403);
 const raw=await request.text();if(raw.length>7000)return json({error:'Keep the support message under 3,000 characters.'},413);let data;try{data=JSON.parse(raw);}catch{return json({error:'Invalid support message.'},400);}
 const subject=String(data.subject||'').trim(),message=String(data.message||'').trim(),context=String(data.context||'').slice(0,1000);
 if(subject.length<3||subject.length>120||message.length<10||message.length>3000)return json({error:'Use a subject of 3–120 characters and a message of 10–3,000 characters.'},400);
 if(!/^[a-f0-9-]{36}$/.test(data.id||''))return json({error:'Invalid message ID.'},400);
 const same=await env.DB.prepare('SELECT id FROM support_tickets WHERE owner=? AND id=?').bind(owner,data.id).first();if(same)return json({id:same.id});
 const count=await env.DB.prepare('SELECT COUNT(*) AS count FROM support_tickets WHERE owner=? AND created_at>?').bind(owner,Date.now()-86400000).first();if(count.count>=5)return json({error:'You can send 5 support messages in 24 hours. Existing replies remain available below.'},429);
 const now=Date.now();await env.DB.prepare('INSERT INTO support_tickets(id,owner,subject,message,context,status,created_at,updated_at) VALUES(?,?,?,?,?,\'open\',?,?)').bind(data.id,owner,subject,message,context,now,now).run();await env.REPORT_EVENT?.('info','support','A new support ticket is waiting.');return json({id:data.id});
}
