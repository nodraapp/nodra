import {createPublicClient,http,parseAbi,decodeEventLog,decodeFunctionData,encodeAbiParameters,keccak256,zeroAddress,getAddress,verifyMessage} from 'viem';
import {market} from '../shared/market.mjs';
const factory='0x7eD598BcEf8bd9Edd8C97A195C6d13f40801EC7e',curve='0x3229fc91b372cddcf417c3ed4404405e5fe8e3f2';
const launchAbi=parseAbi(['struct Launch { address token; address curve; address deployer; address creatorFeeRecipient; address pairToken; uint256 graduationThreshold; uint24 poolFee; int24 tickSpacing; uint16 creatorTaxBps; bool buybackEnabled; uint8 phase; uint256 sweptQuote; uint256 sweptTokens; uint256 sweptAt; bool exists; }','function getLaunchedToken(address token) view returns (Launch)']);
export const paymentAbi=parseAbi(['function transfer(address to,uint256 value) returns (bool)','event Transfer(address indexed from,address indexed to,uint256 value)']);
let cached;
export function chainClient(){return createPublicClient({transport:http(process.env.NODRA_RPC_URL||market.rpc,{timeout:12000,retryCount:1})});}
export async function feeQuote(client=chainClient()){
 if(cached&&Date.now()-cached.checkedAt<30000)return cached;
 if(await client.getChainId()!==market.chainId)throw Error('The payment RPC is on another network.');
 const block=await client.getBlock(),blockNumber=block.number,now=Date.now();if(now-Number(block.timestamp)*1000>120000)throw Error('The RH price read is stale. Try again shortly.');
 const launch=await client.readContract({address:factory,abi:launchAbi,functionName:'getLaunchedToken',args:[market.token],blockNumber});
 if(!launch.exists||launch.token.toLowerCase()!==market.token||launch.curve.toLowerCase()!==curve||launch.pairToken!==zeroAddress)throw Error('The NDRA pricing route could not be verified.');
 let ethPerNdra;
 if(launch.phase===0){const [q,t]=await client.readContract({address:curve,abi:parseAbi(['function getReserves() view returns(uint256 quoteReserve,uint256 tokenReserve)']),functionName:'getReserves',blockNumber});if(q<=0n||t<=0n)throw Error('NDRA price is unavailable.');ethPerNdra=Number(q)/Number(t);}
 else if(launch.phase===2){
  const currencies=[launch.pairToken,launch.token].sort((a,b)=>a.toLowerCase().localeCompare(b.toLowerCase())),poolId=keccak256(encodeAbiParameters([{type:'address'},{type:'address'},{type:'uint24'},{type:'int24'},{type:'address'}],[...currencies,launch.poolFee,launch.tickSpacing,'0xE5e702641Ea86F4ae6cC3cDaeD2B886f976Be044']));
  const [sqrt]=await client.readContract({address:'0xF3334192D15450CdD385c8B70e03f9A6bD9E673b',abi:parseAbi(['function getSlot0(bytes32 poolId) view returns(uint160,int24,uint24,uint24)']),functionName:'getSlot0',args:[poolId],blockNumber});const ratio=(Number(sqrt)/2**96)**2;ethPerNdra=currencies[0].toLowerCase()===market.token?ratio:1/ratio;
 }else throw Error('NDRA is moving between trading phases. A new payment quote will be available after the pool is ready.');
 const response=await fetch('https://coins.llama.fi/prices/current/coingecko:ethereum',{signal:AbortSignal.timeout(10000)});if(!response.ok)throw Error('ETH/USD price is temporarily unavailable.');
 const usd=(await response.json()).coins?.['coingecko:ethereum'];if(!usd||usd.confidence<.9||!Number.isFinite(usd.price)||usd.price<=0||Math.abs(now-usd.timestamp*1000)>900000)throw Error('ETH/USD price is stale. Please try again later.');
 const priceUsd=ethPerNdra*usd.price;if(!Number.isFinite(priceUsd)||priceUsd<=0)throw Error('NDRA price is unavailable.');
 // Round upward to six token decimals. This is a price conversion, never a swap.
 const microAmount=Math.ceil(market.publicationUsd/priceUsd*1e6);if(!Number.isSafeInteger(microAmount)||microAmount<=0)throw Error('The NDRA price is outside the supported payment range.');const amountUnits=(BigInt(microAmount)*10n**12n).toString();
 cached={amountUnits,usd:market.publicationUsd,ndraUsd:priceUsd,ethUsd:usd.price,priceSource:'Pons NDRA reserves / DeFiLlama ETH/USD',sourceUrl:'https://docs.ponsfamily.com/developers/reading-state',priceBlock:blockNumber.toString(),ethPriceAt:usd.timestamp*1000,checkedAt:now};return cached;
}
export async function verifyWallet(address,message,signature){return verifyMessage({address:getAddress(address),message,signature});}
const lower=x=>String(x||'').toLowerCase();
export function inspectPayment(order,tx,receipt,block,safeBlock,chainId){
 if(chainId!==4663||tx.chainId&&Number(tx.chainId)!==4663)throw Error('The transaction is on another network.');
 if(receipt.status!=='success')throw Error('This transaction reverted. No payment was confirmed.');
 if(lower(tx.from)!==lower(order.payer)||lower(tx.to)!==market.token||BigInt(tx.value)!==0n)throw Error('This is not the NDRA payment prepared for your wallet.');
 let call;try{call=decodeFunctionData({abi:paymentAbi,data:tx.input});}catch{throw Error('Pay with the prepared NDRA transfer. Swaps and approvals are not purchases.');}
 if(call.functionName!=='transfer'||lower(call.args[0])!==lower(order.recipient)||call.args[1]!==BigInt(order.amount_units))throw Error('The payment recipient or amount does not match this order.');
 if(BigInt(receipt.blockNumber)<BigInt(order.min_block)||Number(block.timestamp)*1000<order.created_at-15000||(!order.send_lease&&Number(block.timestamp)*1000>order.expires_at))throw Error('This transfer is outside the order’s payment window. Contact support with the transaction hash; do not send again.');
 if(lower(block.hash)!==lower(receipt.blockHash))return {pending:true,message:'Waiting for the payment block to be confirmed.'};
 const matches=receipt.logs.filter(log=>{if(lower(log.address)!==market.token||log.removed)return false;try{const event=decodeEventLog({abi:paymentAbi,data:log.data,topics:log.topics});return event.eventName==='Transfer'&&lower(event.args.from)===lower(order.payer)&&lower(event.args.to)===lower(order.recipient)&&event.args.value===BigInt(order.amount_units);}catch{return false;}});
 if(matches.length!==1)throw Error('The expected NDRA transfer was not found in this receipt.');
 if(safeBlock.number<receipt.blockNumber)return {pending:true,message:'Payment received. Waiting for a safe RH block; this does not send another transaction.'};
 return {pending:false,paidAt:Number(block.timestamp)*1000};
}
export async function verifyPayment(order,hash,client=chainClient()){
 let receipt;try{receipt=await client.getTransactionReceipt({hash});}catch(e){if(e.name==='TransactionReceiptNotFoundError')return {pending:true,message:'Waiting for this transaction to be included. No new payment is needed.'};throw e;}
 const [tx,block,safeBlock,chainId]=await Promise.all([client.getTransaction({hash}),client.getBlock({blockNumber:receipt.blockNumber}),client.getBlock({blockTag:'safe'}),client.getChainId()]);
 if(lower(tx.hash)!==lower(hash)||lower(receipt.transactionHash)!==lower(hash))throw Error('The RPC returned a different transaction. Check again later.');
 return inspectPayment(order,tx,receipt,block,safeBlock,chainId);
}
