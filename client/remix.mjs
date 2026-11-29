import {remixApp} from '../shared/gallery-apps.mjs';
export const REMIX_HANDOFF='nodra-remix-handoff-v1';
export function handoffRemix(input){
 const app=remixApp(input),token=crypto.randomUUID();
 sessionStorage.setItem(REMIX_HANDOFF,JSON.stringify({token,app,createdAt:Date.now()}));
 return '/build?remix='+token;
}
export function readRemixHandoff(token,raw){
 let value;try{value=JSON.parse(raw);}catch{throw Error('This remix could not be opened. Return to the example and press Remix again.');}
 if(!value||value.token!==token||!Number.isFinite(value.createdAt)||Date.now()-value.createdAt>1800000)throw Error('This remix link has expired. Open the example and press Remix again.');
 return value.app;
}
