import {validateArtifact} from './guard.mjs';
import {normalizeGrant} from './app-licenses.mjs';
const clone=value=>JSON.parse(JSON.stringify(value));
const identifier=/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/;
const id=value=>{if(typeof value!=='string'||!identifier.test(value))throw Error('A screen or app ID is invalid.');return value;};
const text=(value,max=80)=>String(value??'').slice(0,max);
function state(value){const json=JSON.stringify(value??{});if(json.length>100000)throw Error('Keep each saved state under 100 KB.');return JSON.parse(json);}
export function normalizeApp(input){
  if(!input||input.schema!=='nodra.app.v1')throw Error('Choose a NODRA app project (.json).');
  if(!Array.isArray(input.screens)||!input.screens.length||input.screens.length>12)throw Error('An app needs 1 to 12 screens.');
  const screens=input.screens.map(s=>{
    if(!s.artifact||['title','summary','html','css','js'].some(k=>typeof s.artifact[k]!=='string'))throw Error('Every screen needs HTML, CSS and JavaScript source.');
    if(s.artifact.html.length+s.artifact.css.length+s.artifact.js.length>100000)throw Error('Keep each screen under 100 KB.');
    return {id:id(s.id),name:text(s.name)||'Untitled screen',artifact:{title:text(s.artifact.title,120)||'Screen',summary:text(s.artifact.summary,1000),html:s.artifact.html,css:s.artifact.css,js:s.artifact.js},state:state(s.state),links:(Array.isArray(s.links)?s.links:[]).slice(0,8).map(l=>({id:id(l.id),label:text(l.label,60),target:text(l.target),selector:text(l.selector,180),showButton:l.showButton!==false}))};
  });
  if(new Set(screens.map(s=>s.id)).size!==screens.length)throw Error('Screen IDs must be unique.');
  const app={schema:'nodra.app.v1',id:id(input.id),name:text(input.name)||'Untitled app',start:text(input.start),screens,sharedState:state(input.sharedState),updatedAt:Number(input.updatedAt)||Date.now()};
  if(input.license)app.license=normalizeGrant(input.license);
  if(input.attributions){if(!Array.isArray(input.attributions)||input.attributions.length>24)throw Error('Keep up to 24 upstream license notices.');app.attributions=input.attributions.map(normalizeGrant);}
  if(input.runState){
    const r=input.runState;
    app.runState={current:text(r.current),history:Array.isArray(r.history)?r.history.slice(-50).map(x=>text(x)):[],sharedState:state(r.sharedState),screenStates:Object.fromEntries(screens.map(s=>[s.id,state(r.screenStates?.[s.id]??s.state)]))};
  }
  if(JSON.stringify(app).length>1100000)throw Error('Keep the complete app under 1.1 MB.');
  return app;
}
export function inspectApp(input){
  let app;try{app=normalizeApp(input);}catch(e){return {errors:[e.message],warnings:[]};}
  const errors=[],warnings=[],ids=new Set(app.screens.map(s=>s.id));
  if(!ids.has(app.start))errors.push('Choose a valid start screen.');
  for(const s of app.screens){
    try{validateArtifact(s.artifact);}catch(e){errors.push(s.name+': '+e.message);}
    const linkIds=new Set();
    for(const l of s.links){
      if(linkIds.has(l.id))errors.push(s.name+': transition IDs must be unique.');linkIds.add(l.id);
      if(!l.label.trim())errors.push(s.name+': give every transition a button label.');
      if(!ids.has(l.target))errors.push(s.name+': choose an existing destination for “'+(l.label||'transition')+'”.');
    }
  }
  const reached=new Set();function visit(key){if(reached.has(key))return;reached.add(key);app.screens.find(s=>s.id===key)?.links.forEach(l=>visit(l.target));}visit(app.start);
  for(const s of app.screens)if(!reached.has(s.id))warnings.push(s.name+' cannot be reached from the start screen.');
  return {errors,warnings};
}
const css='body{padding:30px;font:16px/1.6 system-ui;color:var(--nodra-ink,#202627);background:var(--nodra-paper,#fcfdff)}h1{font:600 32px/1.16 system-ui;letter-spacing:-1px;margin:14px 0}p{color:var(--nodra-muted,#667087);max-width:54ch}label{display:grid;gap:7px;margin:16px 0}input{padding:11px;border:1px solid var(--nodra-border,#d4dced);border-radius:5px;width:100%;background:var(--nodra-field,white)}button{padding:11px 17px;border:1px solid #b2d848;border-radius:5px;background:#c3f53c;color:#243216;font-weight:600;margin:12px 8px 0 0}small{color:#637086}output{display:block;font-size:28px;font-weight:600;color:var(--nodra-accent,#2546e8);margin:20px 0}.error{color:#ac3947}.tag{display:inline-block;background:#eef5dd;color:#4c631c;padding:3px 8px;border-radius:3px;font-size:12px}dl{display:grid;grid-template-columns:1fr 1fr;gap:12px}dt{color:var(--nodra-muted,#667087)}dd{margin:0;font-weight:600}';
export function blankScreen(key='screen-'+crypto.randomUUID().slice(0,8),name='New screen'){
  return {id:key,name,artifact:{title:name,summary:'An editable app screen.',html:'<span class="tag">Made with NODRA</span><h1>Your next idea.</h1><p>Edit this screen, then add a transition below.</p>',css,js:''},state:{},links:[]};
}
export function starterApp(){
  const welcome=blankScreen('welcome','Welcome');
  welcome.artifact.html='<span class="tag">Robinhood Chain</span><h1>A little structure for your ETH budget.</h1><p>Set a capped budget, split it across planned runs, and keep the summary in one small app.</p><p>Your inputs, connected across three screens.</p><button data-nodra-go="budget">Plan my budget</button>';
  welcome.links=[{id:'begin',label:'Plan my budget',target:'budget',selector:'',showButton:false}];
  const budget=blankScreen('budget','Budget planner');
  budget.artifact.html='<span class="tag">ETH budget</span><h1>Give the idea a budget.</h1><form id="budget-form"><label>Total budget (ETH)<input id="eth" type="number" min="0.000001" step="any" value="0.2" required></label><label>Number of runs<input id="runs" type="number" min="1" max="100" step="1" value="20" required></label><output id="allocation"></output><p id="error" class="error" role="status"></p><button type="submit">Review plan</button></form>';
  budget.artifact.js="const saved=window.nodra.getAppState();const eth=document.querySelector('#eth'),runs=document.querySelector('#runs'),out=document.querySelector('#allocation');eth.value=saved.eth??0.2;runs.value=saved.runs??20;function calculate(){const e=Number(eth.value),n=Number(runs.value),valid=Number.isFinite(e)&&e>0&&Number.isInteger(n)&&n>=1&&n<=100;out.textContent=valid?(e/n).toFixed(6)+' ETH per run':'Enter a positive budget and 1–100 whole runs.';return valid;}[eth,runs].forEach(el=>el.addEventListener('input',calculate));document.querySelector('#budget-form').addEventListener('submit',event=>{event.preventDefault();if(!calculate())return;window.nodra.setAppState({eth:Number(eth.value),runs:Number(runs.value)});window.nodra.go('summary');});calculate();";
  budget.links=[{id:'review',label:'Review plan',target:'summary',selector:'',showButton:false},{id:'home',label:'Welcome',target:'welcome',selector:''}];
  const summary=blankScreen('summary','Summary');
  summary.artifact.html='<span class="tag">Your saved plan</span><h1>A plan you can revisit.</h1><dl><dt>Total budget</dt><dd id="total"></dd><dt>Runs</dt><dd id="count"></dd><dt>Budget per run</dt><dd id="each"></dd></dl><p>Revisit your numbers, edit the budget, and keep building.</p><button data-nodra-go="budget">Edit my plan</button>';
  summary.artifact.js="const s=window.nodra.getAppState();const eth=Number(s.eth)||0.2,runs=Number(s.runs)||20;document.querySelector('#total').textContent=eth+' ETH';document.querySelector('#count').textContent=String(runs);document.querySelector('#each').textContent=(eth/runs).toFixed(6)+' ETH';";
  summary.links=[{id:'edit',label:'Edit my plan',target:'budget',selector:'',showButton:false},{id:'again',label:'Start',target:'welcome',selector:''}];
  return {schema:'nodra.app.v1',id:crypto.randomUUID(),name:'ETH Budget Journey',start:'welcome',screens:[welcome,budget,summary],sharedState:{eth:.2,runs:20},updatedAt:Date.now()};
}
export const copyApp=clone;
