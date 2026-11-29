import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {parseAbi,encodeFunctionData,encodeEventTopics,encodeAbiParameters} from 'viem';
import {privateKeyToAccount} from 'viem/accounts';
import {DatabaseSync,d1Adapter} from '../scripts/local-db.mjs';
import {starterApp} from '../shared/app-model.mjs';
import {ndraUnits,ndraAmount,market} from '../shared/market.mjs';
import {handleMarket} from '../worker/market.mjs';
import {handlePublishing} from '../worker/publishing.mjs';
import {handleApps} from '../worker/apps.mjs';
import {inspectPayment,paymentAbi,verifyWallet} from '../server/market-chain.mjs';
// Public synthetic test identities; never funded, never used by deployed code.
const signer=privateKeyToAccount('0x'+'11'.repeat(32)),payer=signer.address.toLowerCase(),seller='0x'+'22'.repeat(20),hash='0x'+'ab'.repeat(32),secondHash='0x'+'cd'.repeat(32);
const req=(path,method='GET',body,owner='buyer')=>new Request('https://site.test'+path,{method,headers:{origin:'https://site.test','content-type':'application/json',...(owner?{'oai-authenticated-user-id':owner}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});
function setup(){const db=new DatabaseSync(':memory:');for(const n of readdirSync('drizzle').filter(x=>x.endsWith('.sql')).sort())db.exec(readFileSync('drizzle/'+n,'utf8'));const env={DB:d1Adapter(db),MARKET_ENABLED:true,CHAIN:{head:async()=>123n,feeQuote:async()=>({amountUnits:ndraUnits('200'),usd:1,checkedAt:Date.now()}),walletMessage:(a,o,n)=>o+' '+a+' '+n,verifyWallet,verifyPayment:async()=>({pending:false,paidAt:Date.now()})}};for(const [owner,address] of [['buyer',payer],['seller',seller]])db.prepare('INSERT INTO market_wallets VALUES(?,?,?)').run(owner,address,Date.now());return {db,env};}
async function app(env,owner='seller',name='A paid useful app'){const app=starterApp();app.name=name;assert.equal((await handleApps(req('/api/apps/'+app.id,'PUT',{app,baseRevision:0},owner),env)).status,200);return app;}
async function paidPublication(db,env,source){db.prepare('INSERT INTO market_publications VALUES(?,?,?,?)').run('seller',source.id,null,Date.now());const r=await handlePublishing(req('/api/apps/'+source.id+'/publication','POST',{sourceRevision:1,basePublicationRevision:0,licenseId:'mit',grantConfirmed:true,accessMode:'paid',priceNdra:'250',listedInGallery:true,galleryDescription:'An editable app with three connected screens.',galleryCategory:'Everyday tools'},'seller'),env);assert.equal(r.status,200);return (await r.json()).publication;}
async function order(env,kind,id){const r=await handleMarket(req('/api/market/orders','POST',{kind,subjectId:id}),env);assert.equal(r.status,200);return (await r.json()).order;}
async function confirm(env,id,tx=hash){return handleMarket(req('/api/market/orders/'+id+'/verify','POST',{hash:tx}),env);}

test('NDRA amounts use exact base units and reject zero, exponent, negative and excessive decimal inputs',()=>{assert.equal(ndraUnits('123456.123456'),'123456123456000000000000');assert.equal(ndraAmount('123456123456000000000000'),'123456.123456');for(const x of ['0','-1','1e6','Infinity','.2','1.1234567'])assert.throws(()=>ndraUnits(x));});
test('paid app source is locked until confirmation, then survives unlisting, unpublishing and reload',async()=>{
 const {db,env}=setup(),source=await app(env),p=await paidPublication(db,env,source),path='/api/public/apps/'+p.id;
 const locked=await handlePublishing(req(path,'GET',undefined,null),env),payload=await locked.json();assert.equal(locked.status,402);assert.equal(payload.app,undefined);assert.equal(payload.listing.priceNdra,'250');assert.ok(!JSON.stringify(payload).includes('artifact'));
 assert.equal((await handlePublishing(req(path,'GET',undefined,'stranger'),env)).status,402);
 const one=await order(env,'purchase',p.id),again=await order(env,'purchase',p.id);assert.equal(again.id,one.id);assert.equal(one.amountNdra,'250');assert.equal(one.recipient,seller);
 let pending=true;env.CHAIN.verifyPayment=async()=>pending?{pending:true,message:'Awaiting safe block'}:{pending:false,paidAt:Date.now()};const before=await (await confirm(env,one.id)).json();assert.equal(before.pending,true);assert.equal((await handlePublishing(req(path),env)).status,402);pending=false;
 assert.equal((await confirm(env,one.id)).status,200);assert.equal((await confirm(env,one.id)).status,200);assert.equal(db.prepare('SELECT COUNT(*) AS n FROM market_purchases').get().n,1);
 let unlocked=await (await handlePublishing(req(path),env)).json();assert.equal(unlocked.app.name,source.name);assert.equal(unlocked.purchased,true);assert.equal((await handlePublishing(req(path,'GET',undefined,'stranger'),env)).status,402);
 await handlePublishing(req('/api/apps/'+source.id+'/publication','DELETE',{basePublicationRevision:1},'seller'),env);
 assert.equal((await handlePublishing(req(path,'GET',undefined,null),env)).status,404);unlocked=await (await handlePublishing(req(path),env)).json();assert.equal(unlocked.app.screens.length,3);
 const account=await (await handleMarket(req('/api/market/account'),env)).json();assert.equal(account.purchases.length,1);assert.equal(account.orders[0].status,'confirmed');assert.equal(account.purchases[0].id,p.id);
 const sales=await (await handleMarket(req('/api/market/account','GET',undefined,'seller'),env)).json();assert.equal(sales.sales.length,1);assert.equal(sales.sales[0].amountNdra,'250');assert.equal(sales.sales[0].payload,undefined);db.close();
});
test('publication is $1 converted to NDRA once per app; a failed publish cannot bypass the payment gate',async()=>{
 const {db,env}=setup(),source=await app(env,'buyer','New public app'),path='/api/apps/'+source.id+'/publication',body={sourceRevision:1,basePublicationRevision:0,licenseId:'mit',grantConfirmed:true};
 assert.equal((await handlePublishing(req(path,'POST',body),env)).status,402);
 assert.equal((await handlePublishing(req(path,'PATCH',{listedInGallery:false,basePublicationRevision:0,licenseId:'mit',grantConfirmed:true}),env)).status,404);
 const fee=await order(env,'publication',source.id);assert.equal(fee.amountNdra,'200');assert.equal(fee.quote.usd,1);assert.equal(fee.recipient,market.treasury.toLowerCase());assert.equal((await confirm(env,fee.id)).status,200);
 let published=await handlePublishing(req(path,'POST',body),env);assert.equal(published.status,200);const p=(await published.json()).publication;
 published=await handlePublishing(req(path,'POST',{...body,basePublicationRevision:p.revision}),env);assert.equal(published.status,200);assert.equal((await (await handlePublishing(req(path),env)).json()).feeRequired,false);
 assert.equal((await (await handleMarket(req('/api/market/orders','POST',{kind:'publication',subjectId:source.id}),env)).json()).credited,true);db.close();
});
test('payment receipts cannot be reused, and confirmation plus delivery roll back together',async()=>{
 const {db,env}=setup(),one=await paidPublication(db,env,await app(env)),two=await paidPublication(db,env,await app(env,'seller','Second paid app'));
 const first=await order(env,'purchase',one.id);await confirm(env,first.id);const second=await order(env,'purchase',two.id);assert.equal((await confirm(env,second.id)).status,409);assert.equal(db.prepare('SELECT COUNT(*) AS n FROM market_purchases').get().n,1);
 db.exec("CREATE TRIGGER reject_purchase BEFORE INSERT ON market_purchases BEGIN SELECT RAISE(ABORT,'test storage failure'); END");assert.equal((await confirm(env,second.id,secondHash)).status,503);assert.equal(db.prepare('SELECT status FROM market_orders WHERE id=?').get(second.id).status,'pending');db.exec('DROP TRIGGER reject_purchase');assert.equal((await confirm(env,second.id,secondHash)).status,200);db.close();
});
test('wallet messages are scoped to one owner, expire, and can be consumed only once',async()=>{
 const {db,env}=setup(),request=await handleMarket(req('/api/market/wallet/challenge','POST',{address:payer}),env),challenge=await request.json(),signature=await signer.signMessage({message:challenge.message});
 assert.equal((await handleMarket(req('/api/market/wallet/verify','POST',{id:challenge.id,signature},'stranger'),env)).status,400);
 assert.equal((await handleMarket(req('/api/market/wallet/verify','POST',{id:challenge.id,signature}),env)).status,200);
 assert.equal((await handleMarket(req('/api/market/wallet/verify','POST',{id:challenge.id,signature}),env)).status,400);
 const later=await (await handleMarket(req('/api/market/wallet/challenge','POST',{address:payer}),env)).json();db.prepare('UPDATE wallet_challenges SET expires_at=0 WHERE id=?').run(later.id);assert.equal((await handleMarket(req('/api/market/wallet/verify','POST',{id:later.id,signature}),env)).status,400);db.close();
});
test('guest, foreign-origin, self-purchase and direct fee bypasses fail before any transfer',async()=>{
 const {db,env}=setup(),source=await app(env),p=await paidPublication(db,env,source);
 assert.equal((await handleMarket(req('/api/market/account','GET',undefined,null),env)).status,401);
 assert.equal((await handleMarket(req('/api/market/orders','POST',{kind:'purchase',subjectId:p.id}),{...env,MARKET_GUEST:true})).status,403);
 const foreign=req('/api/market/orders','POST',{kind:'purchase',subjectId:p.id});foreign.headers.set('origin','https://other.test');assert.equal((await handleMarket(foreign,env)).status,403);
 assert.equal((await handleMarket(req('/api/market/orders','POST',{kind:'purchase',subjectId:p.id},'seller'),env)).status,400);
 const free=await app(env,'buyer');db.prepare('INSERT INTO market_publications VALUES(?,?,?,?)').run('buyer',free.id,null,Date.now());let r=await handlePublishing(req('/api/apps/'+free.id+'/publication','POST',{sourceRevision:1,basePublicationRevision:0,licenseId:'mit',grantConfirmed:true}),env);assert.equal(r.status,200);r=await handlePublishing(req('/api/apps/'+free.id+'/publication','POST',{sourceRevision:1,basePublicationRevision:1,accessMode:'paid',priceNdra:'5'}),env);assert.equal(r.status,400);db.close();
});
test('a quoted paid copy and price are frozen before author edits or unpublishes the listing',async()=>{
 const {db,env}=setup(),source=await app(env),p=await paidPublication(db,env,source),purchase=await order(env,'purchase',p.id);db.prepare("UPDATE public_apps SET price_units=?,name='Changed title' WHERE id=?").run(ndraUnits('999'),p.id);await handlePublishing(req('/api/apps/'+source.id+'/publication','DELETE',{basePublicationRevision:1},'seller'),env);await confirm(env,purchase.id);const data=await (await handlePublishing(req('/api/public/apps/'+p.id),env)).json();assert.equal(data.app.name,source.name);assert.deepEqual(data.app.license,purchase.license);assert.ok(purchase.license?.termsHash);assert.equal(purchase.payload,undefined);assert.equal(db.prepare('SELECT amount_units FROM market_orders WHERE id=?').get(purchase.id).amount_units,ndraUnits('250'));db.close();
});
function payment(){const order={payer,recipient:seller,amount_units:ndraUnits('250'),min_block:'123',created_at:100000,expires_at:700000},blockHash='0x'+'ee'.repeat(32),tx={from:payer,to:market.token,value:0n,chainId:4663,input:encodeFunctionData({abi:paymentAbi,functionName:'transfer',args:[seller,250n*10n**18n]})},receipt={status:'success',blockNumber:124n,blockHash,logs:[{address:market.token,topics:encodeEventTopics({abi:paymentAbi,eventName:'Transfer',args:{from:payer,to:seller}}),data:encodeAbiParameters([{type:'uint256'}],[250n*10n**18n])}]},block={hash:blockHash,timestamp:110n},safe={number:125n};return {order,tx,receipt,block,safe};}
test('onchain validation requires the right chain, sender, recipient, token, amount, logs and safe block',()=>{
 let p=payment();assert.equal(inspectPayment(p.order,p.tx,p.receipt,p.block,p.safe,4663).pending,false);
 const scenarios=[p=>p.tx.from=seller,p=>p.tx.to=seller,p=>p.tx.value=1n,p=>p.receipt.status='reverted',p=>p.receipt.logs=[],p=>p.receipt.logs[0].address=seller,p=>p.receipt.logs[0].removed=true,p=>p.order.amount_units='1',p=>p.block.timestamp=701n];for(const alter of scenarios){p=payment();alter(p);assert.throws(()=>inspectPayment(p.order,p.tx,p.receipt,p.block,p.safe,4663));}
 p=payment();assert.throws(()=>inspectPayment(p.order,p.tx,p.receipt,p.block,p.safe,1));p=payment();assert.equal(inspectPayment(p.order,p.tx,p.receipt,p.block,{number:123n},4663).pending,true);p.block.hash='0x'+'ff'.repeat(32);assert.equal(inspectPayment(p.order,p.tx,p.receipt,p.block,p.safe,4663).pending,true);
 p=payment();p.tx.input=encodeFunctionData({abi:parseAbi(['function approve(address,uint256)']),functionName:'approve',args:[seller,250n]});assert.throws(()=>inspectPayment(p.order,p.tx,p.receipt,p.block,p.safe,4663));
});

test('one wallet send reservation spans tabs; only its explicit rejection can release it',async()=>{
 const {db,env}=setup(),source=await app(env,'buyer'),fee=await order(env,'publication',source.id),path='/api/market/orders/'+fee.id+'/send';
 const first=await handleMarket(req(path,'POST',{action:'reserve'}),env);assert.equal(first.status,200);const {lease}=await first.json();assert.ok(lease);
 assert.equal((await handleMarket(req(path,'POST',{action:'reserve'}),env)).status,409);
 db.prepare('UPDATE market_orders SET expires_at=0 WHERE id=?').run(fee.id);assert.equal((await order(env,'publication',source.id)).id,fee.id);
 assert.equal((await handleMarket(req(path,'POST',{action:'release',lease:'wrong'}),env)).status,409);
 assert.equal((await handleMarket(req(path,'POST',{action:'release',lease}),env)).status,200);assert.notEqual((await order(env,'publication',source.id)).id,fee.id);
 const p=payment();p.order.send_lease=lease;p.block.timestamp=701n;assert.equal(inspectPayment(p.order,p.tx,p.receipt,p.block,p.safe,4663).pending,false);db.close();
});

test('pausing new payments keeps receipt checks, acquired copies and the publication fee gate intact',async()=>{
 const {db,env}=setup(),source=await app(env,'buyer'),fee=await order(env,'publication',source.id),paused={...env,MARKET_PAUSED:true};
 assert.equal((await handleMarket(req('/api/market/orders','POST',{kind:'publication',subjectId:source.id}),paused)).status,503);
 assert.equal((await handlePublishing(req('/api/apps/'+source.id+'/publication','POST',{sourceRevision:1,basePublicationRevision:0,licenseId:'mit',grantConfirmed:true}),paused)).status,402);
 assert.equal((await confirm(paused,fee.id)).status,200);assert.equal((await handleMarket(req('/api/market/account'),paused)).status,200);db.close();
});

test('author revenue includes the full ledger even when only 100 recent receipts are displayed',async()=>{
 const {db,env}=setup();for(let i=0;i<101;i++)db.prepare("INSERT INTO market_orders(id,owner,kind,subject_id,seller_owner,name,payer,recipient,amount_units,min_block,status,created_at,expires_at,paid_at) VALUES(?,?,'purchase',?,'seller','Fixture',?,?,?,'1','confirmed',?,?,?)").run(crypto.randomUUID(),'buyer-'+i,crypto.randomUUID(),payer,seller,ndraUnits('250'),Date.now(),Date.now()+600000,Date.now());
 const data=await (await handleMarket(req('/api/market/account','GET',undefined,'seller'),env)).json();assert.equal(data.sales.length,100);assert.equal(data.salesCount,101);assert.equal(data.earningsUnits,ndraUnits('25250'));db.close();
});
