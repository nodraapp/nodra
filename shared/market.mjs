import {licenseSummary} from './app-licenses.mjs';
import {NDRA} from './token.mjs';
export const market=Object.freeze({chainId:4663,token:NDRA.contract,decimals:18,publicationUsd:1,treasury:'0x442D1BD17645c8373baC064F2AE85c788B7b5394',commissionBps:0,quoteSeconds:600,rpc:'https://rpc.mainnet.chain.robinhood.com'});
export const publicId=id=>/^[a-f0-9-]{36}$/.test(id||'');
export const walletAddress=address=>/^0x[a-fA-F0-9]{40}$/.test(address||'')&&!/^0x0{40}$/i.test(address);
export function ndraUnits(value){
 const text=String(value??'').trim();if(!/^(0|[1-9]\d{0,11})(\.\d{1,6})?$/.test(text))throw Error('Enter a price from 0.000001 to 999,999,999,999 NDRA, with up to six decimal places.');
 const [whole,fraction='']=text.split('.'),units=BigInt(whole)*10n**18n+BigInt(fraction.padEnd(18,'0'));if(units<=0n)throw Error('Set a price greater than zero.');return units.toString();
}
export function ndraAmount(raw){const value=BigInt(raw||0),whole=value/10n**18n,fraction=(value%10n**18n).toString().padStart(18,'0').replace(/0+$/,'');return whole.toString()+(fraction?'.'+fraction:'');}
export function offerFields(data,prior){
 const mode=data.accessMode??prior?.access_mode??'free';if(!['free','paid'].includes(mode))throw Error('Choose Free or Paid.');
 if(prior?.access_mode==='free'&&mode==='paid')throw Error('This version was already shared for free. Duplicate the app to sell a separate edition.');
 if(prior?.access_mode==='paid'&&mode!=='paid')throw Error('Keep this paid edition separate. Publish a free copy as another app.');
 return {mode,priceUnits:mode==='paid'?(data.priceNdra===undefined?prior?.price_units:ndraUnits(data.priceNdra)):'0'};
}
export const offerSummary=row=>({accessMode:row.access_mode||'free',priceNdra:ndraAmount(row.price_units),currency:'NDRA',payoutAddress:row.access_mode==='paid'?row.payout_address:null});
export const orderSummary=row=>({license:row.kind==='purchase'&&row.payload?licenseSummary(JSON.parse(row.payload)):null,id:row.id,kind:row.kind,subjectId:row.subject_id,name:row.name,amountNdra:ndraAmount(row.amount_units),amountUnits:row.amount_units,currency:'NDRA',chainId:4663,token:market.token,payer:row.payer,recipient:row.recipient,status:row.status,sendInProgress:!!row.send_lease,transaction:row.tx_hash||row.submitted_hash,createdAt:row.created_at,expiresAt:row.expires_at,paidAt:row.paid_at,quote:row.quote_payload?JSON.parse(row.quote_payload):null});
