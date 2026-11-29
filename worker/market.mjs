import {market,publicId,walletAddress,orderSummary} from '../shared/market.mjs';
import {publicSnapshot} from '../shared/publishing.mjs';
const json=(data,status=200)=>Response.json(data,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
const error=(message,status=400)=>Object.assign(Error(message),{status});
export async function publicationCredit(db,owner,id){return !!await db.prepare('SELECT app_id FROM market_publications WHERE owner=? AND app_id=?').bind(owner,id).first();}
export async function purchasedApp(db,owner,id){if(!owner)return null;return db.prepare('SELECT p.*,a.id AS author_id,a.display_name AS author_name FROM market_purchases p LEFT JOIN author_profiles a ON a.owner=p.seller_owner WHERE p.owner=? AND p.public_id=?').bind(owner,id).first();}
export async function handleMarket(request,env){
 const url=new URL(request.url),path=url.pathname,owner=request.headers.get('oai-authenticated-user-id');
 if(path==='/api/market/config'&&request.method==='GET')return json({enabled:!!env.MARKET_ENABLED&&!env.MARKET_PAUSED,chainId:4663,currency:'NDRA',token:market.token,publicationUsd:1,treasury:market.treasury,commissionBps:0,quoteSeconds:market.quoteSeconds});
 if(!owner)return json({error:'Sign in to manage purchases and author earnings.'},401);
 if(!env.MARKET_ENABLED||!env.DB?.transaction)return json({error:'Marketplace payments are unavailable. Your private apps are unchanged.'},503);
 const db=env.DB;
 try{
  if(request.method==='GET'&&path==='/api/market/account'){
   const wallet=await db.prepare('SELECT address,verified_at FROM market_wallets WHERE owner=?').bind(owner).first();
   const orders=await db.prepare('SELECT * FROM market_orders WHERE owner=? ORDER BY created_at DESC LIMIT 50').bind(owner).all();
   const purchases=await db.prepare('SELECT public_id,name,revision,paid_at FROM market_purchases WHERE owner=? ORDER BY paid_at DESC LIMIT 100').bind(owner).all();
   const sales=await db.prepare("SELECT id,name,amount_units,tx_hash,paid_at,recipient FROM market_orders WHERE seller_owner=? AND kind='purchase' AND status='confirmed' ORDER BY paid_at DESC LIMIT 100").bind(owner).all();
   const revenue=await db.prepare("SELECT amount_units FROM market_orders WHERE seller_owner=? AND kind='purchase' AND status='confirmed'").bind(owner).all();
   return json({wallet,needsAccount:!!env.MARKET_GUEST,earningsUnits:revenue.results.reduce((sum,x)=>sum+BigInt(x.amount_units),0n).toString(),salesCount:revenue.results.length,orders:orders.results.map(orderSummary),purchases:purchases.results.map(x=>({id:x.public_id,name:x.name,revision:x.revision,paidAt:x.paid_at,url:'/share?id='+x.public_id})),sales:sales.results.map(x=>({id:x.id,name:x.name,amountNdra:orderSummary(x).amountNdra,transaction:x.tx_hash,paidAt:x.paid_at,recipient:x.recipient}))});
  }
  if(!['POST','GET'].includes(request.method))throw error('Method not allowed.',405);
  if(request.method==='GET')throw error('Marketplace item not found.',404);
  if(env.MARKET_PAUSED&&!/\/verify$/.test(path))throw error('New payments are paused. Saved payments can still be checked and purchased apps remain available.',503);
  if(env.MARKET_GUEST)return json({error:'Save an account or sign in before using real payments. Your purchases need a recoverable account.',needsAccount:true},403);
  if(request.headers.get('origin')!==url.origin)throw error('Open payments from NODRA.',403);
  if(!request.headers.get('content-type')?.startsWith('application/json'))throw error('Send payment settings as JSON.',415);
  const raw=await request.text();if(raw.length>5000)throw error('Payment settings are too large.',413);let data;try{data=JSON.parse(raw);}catch{throw error('Invalid payment settings.');}if(!data||typeof data!=='object'||Array.isArray(data))throw error('Invalid payment settings.');
  if(path==='/api/market/wallet/challenge'){
   if(!walletAddress(data.address))throw error('Choose a valid wallet address.');
   const recent=await db.prepare('SELECT COUNT(*) AS n FROM wallet_challenges WHERE owner=? AND expires_at>?').bind(owner,Date.now()).first();if(Number(recent.n)>=8)throw error('Use an existing wallet request or wait five minutes.',429);
   const id=crypto.randomUUID(),address=data.address.toLowerCase(),expiresAt=Date.now()+300000,nonce=crypto.randomUUID().replaceAll('-',''),message=env.CHAIN.walletMessage(address,url.origin,nonce,expiresAt);
   await db.prepare('INSERT INTO wallet_challenges(id,owner,address,message,expires_at) VALUES(?,?,?,?,?)').bind(id,owner,address,message,expiresAt).run();return json({id,address,message,expiresAt});
  }
  if(path==='/api/market/wallet/verify'){
   if(!publicId(data.id)||!/^0x[a-fA-F0-9]{130}$/.test(data.signature||''))throw error('Sign the prepared wallet message.');
   const challenge=await db.prepare('SELECT * FROM wallet_challenges WHERE id=? AND owner=? AND used_at IS NULL').bind(data.id,owner).first();if(!challenge||challenge.expires_at<Date.now())throw error('This wallet request expired. Connect again.');
   if(!await env.CHAIN.verifyWallet(challenge.address,challenge.message,data.signature))throw error('This signature does not match the selected wallet.');
   await db.transaction(async tx=>{const used=await tx.prepare('UPDATE wallet_challenges SET used_at=? WHERE id=? AND owner=? AND used_at IS NULL AND expires_at>?').bind(Date.now(),challenge.id,owner,Date.now()).run();if(!used.meta.changes)throw error('This wallet request was already used.');await tx.prepare('INSERT INTO market_wallets(owner,address,verified_at) VALUES(?,?,?) ON CONFLICT(owner) DO UPDATE SET address=excluded.address,verified_at=excluded.verified_at').bind(owner,challenge.address,Date.now()).run();});return json({wallet:{address:challenge.address}});
  }
  if(path==='/api/market/orders'){
   if(!['publication','purchase'].includes(data.kind)||!publicId(data.subjectId))throw error('Choose an app to publish or buy.');
   const wallet=await db.prepare('SELECT address FROM market_wallets WHERE owner=?').bind(owner).first();if(!wallet)throw error('Connect and verify your wallet first.',409);
   let amount,recipient,name,payload=null,seller=null,revision=null,quote=null;
   if(data.kind==='publication'){
    const app=await db.prepare('SELECT * FROM app_projects WHERE owner=? AND id=? AND deleted_at IS NULL').bind(owner,data.subjectId).first();if(!app)throw error('Save an active app before paying to publish it.',404);
    publicSnapshot(JSON.parse(app.payload),crypto.randomUUID(),false);
    if(await publicationCredit(db,owner,app.id))return json({credited:true});
    quote=await env.CHAIN.feeQuote();amount=quote.amountUnits;recipient=market.treasury.toLowerCase();name=app.name;
   }else{
    const bought=await purchasedApp(db,owner,data.subjectId);if(bought)return json({purchased:true,url:'/share?id='+data.subjectId});
    const app=await db.prepare('SELECT p.* FROM public_apps p JOIN app_projects a ON a.id=p.app_id AND a.owner=p.owner WHERE p.id=? AND a.deleted_at IS NULL').bind(data.subjectId).first();if(!app)throw error('This app is no longer for sale.',404);
    if(app.access_mode!=='paid'||!walletAddress(app.payout_address))throw error('This is not a paid app. Open it directly.');
    if(app.owner===owner||app.payout_address.toLowerCase()===wallet.address)throw error('This is your app. Open it from your workspace.');
    amount=app.price_units;recipient=app.payout_address.toLowerCase();name=app.name;payload=app.payload;seller=app.owner;revision=app.revision;
   }
   if(!/^\d+$/.test(amount||'')||BigInt(amount)<=0n)throw error('The app price is unavailable.',503);
   const head=await env.CHAIN.head();
   return await db.transaction(async tx=>{
    if(data.kind==='publication'&&await publicationCredit(tx,owner,data.subjectId))return json({credited:true});
    if(data.kind==='purchase'&&await purchasedApp(tx,owner,data.subjectId))return json({purchased:true,url:'/share?id='+data.subjectId});
    const existing=await tx.prepare("SELECT * FROM market_orders WHERE owner=? AND kind=? AND subject_id=? AND status='pending' AND (submitted_hash IS NOT NULL OR send_lease IS NOT NULL OR expires_at>?) ORDER BY created_at DESC LIMIT 1").bind(owner,data.kind,data.subjectId,Date.now()+30000).first();if(existing)return json({order:orderSummary(existing)});
    const id=crypto.randomUUID(),now=Date.now(),expires=now+market.quoteSeconds*1000;
    await tx.prepare('INSERT INTO market_orders(id,owner,kind,subject_id,seller_owner,name,payload,revision,payer,recipient,amount_units,quote_payload,min_block,status,created_at,expires_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(id,owner,data.kind,data.subjectId,seller,name,payload,revision,wallet.address,recipient,amount,quote?JSON.stringify(quote):null,head.toString(),'pending',now,expires).run();
    return json({order:orderSummary(await tx.prepare('SELECT * FROM market_orders WHERE id=?').bind(id).first())});
   });
  }
  const send=path.match(/^\/api\/market\/orders\/([a-f0-9-]{36})\/send$/);
  if(send)return await db.transaction(async tx=>{
   const order=await tx.prepare('SELECT * FROM market_orders WHERE id=? AND owner=?').bind(send[1],owner).first();if(!order)throw error('This order was not found.',404);
   if(data.action==='release'){
    if(!data.lease||data.lease!==order.send_lease||order.submitted_hash||order.status!=='pending')throw error('This wallet request cannot be reset. Check its saved transaction instead.',409);
    await tx.prepare('UPDATE market_orders SET send_lease=NULL WHERE id=? AND owner=?').bind(order.id,owner).run();return json({released:true});
   }
   if(data.action!=='reserve')throw error('Choose a valid wallet action.');
   if(order.status!=='pending'||order.submitted_hash||order.send_lease)throw error('This payment is already open or submitted. Check the saved payment instead of sending again.',409);
   if(order.expires_at-Date.now()<15000)throw error('Refresh the expired quote before opening your wallet.',409);
   const lease=crypto.randomUUID();await tx.prepare('UPDATE market_orders SET send_lease=? WHERE id=? AND owner=?').bind(lease,order.id,owner).run();return json({lease});
  });
  const verify=path.match(/^\/api\/market\/orders\/([a-f0-9-]{36})\/verify$/);
  if(verify){
   if(!/^0x[a-fA-F0-9]{64}$/.test(data.hash||''))throw error('Enter the transaction hash from your wallet.');
   const order=await db.prepare('SELECT * FROM market_orders WHERE id=? AND owner=?').bind(verify[1],owner).first();if(!order)throw error('This order could not be found.',404);if(order.status==='confirmed')return json({order:orderSummary(order)});
   const hash=data.hash.toLowerCase();await db.prepare("UPDATE market_orders SET submitted_hash=? WHERE id=? AND owner=? AND status='pending'").bind(hash,order.id,owner).run();
   const proof=await env.CHAIN.verifyPayment(order,hash);if(proof.pending)return json({pending:true,message:proof.message,order:orderSummary({...order,submitted_hash:hash})});
   return await db.transaction(async tx=>{
    const current=await tx.prepare('SELECT * FROM market_orders WHERE id=? AND owner=?').bind(order.id,owner).first();if(current.status==='confirmed')return json({order:orderSummary(current)});
    const reused=await tx.prepare('SELECT id FROM market_orders WHERE tx_hash=?').bind(hash).first();if(reused&&reused.id!==current.id)throw error('This transaction already belongs to another order.',409);
    // Commit payment and entitlement together. The frozen paid copy survives unpublishing.
    const changed=await tx.prepare("UPDATE market_orders SET status='confirmed',tx_hash=?,paid_at=? WHERE id=? AND owner=? AND status='pending'").bind(hash,proof.paidAt,current.id,owner).run();if(!changed.meta.changes)throw error('This order changed. Refresh it before continuing.',409);
    if(current.kind==='publication')await tx.prepare('INSERT OR IGNORE INTO market_publications(owner,app_id,order_id,paid_at) VALUES(?,?,?,?)').bind(owner,current.subject_id,current.id,proof.paidAt).run();
    else await tx.prepare('INSERT OR IGNORE INTO market_purchases(owner,public_id,seller_owner,order_id,name,payload,revision,paid_at) VALUES(?,?,?,?,?,?,?,?)').bind(owner,current.subject_id,current.seller_owner,current.id,current.name,current.payload,current.revision,proof.paidAt).run();
    return json({order:orderSummary({...current,status:'confirmed',tx_hash:hash,paid_at:proof.paidAt})});
   });
  }
  throw error('Marketplace action not found.',404);
 }catch(e){if(e.status)return json({error:e.message},e.status);return json({error:/\/orders\/.+\/verify$/.test(path)?'Payment could not be checked. Your saved order is retained. Check it again before sending anything else.':'An exact payment could not be prepared. Please try again shortly.'},503);}
}
