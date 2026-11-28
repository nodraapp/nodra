export const TYPES = {
  start:{label:'Start',symbol:'S',detail:'The beginning of your tool'},
  budget:{label:'Budget input',symbol:'B',detail:'An ETH budget and a run schedule'},
  input:{label:'Input',symbol:'I',detail:'Give a number a name'},
  calculate:{label:'Calculate',symbol:'=',detail:'Calculate from your inputs'},
  condition:{label:'Condition',symbol:'?',detail:'Choose between two paths'},
  repeat:{label:'Repeat',symbol:'N',detail:'Repeat a calculation, up to 100 times'},
  schedule:{label:'Build schedule',symbol:'T',detail:'Plan runs within the total budget'},
  network:{label:'Read network',symbol:'R',detail:'Read the public Robinhood RPC'},
  output:{label:'Output',symbol:'O',detail:'Show the result of your tool'},
  end:{label:'End',symbol:'E',detail:'Finish the run'}
};
export const NETWORKS={
  mainnet:{name:'Robinhood Chain',chainId:4663,rpc:'https://rpc.mainnet.chain.robinhood.com'},
  testnet:{name:'Robinhood Chain Testnet',chainId:46630,rpc:'https://rpc.testnet.chain.robinhood.com'}
};
export function uid(){return 'n'+Math.random().toString(36).slice(2,10);}
export function makeNode(type,index=0){
  const params={
    budget:{budget:0.2,runs:20,hours:4,feeBps:25,gasPerRun:0.000001,ethUsd:3000},
    input:{key:'value',value:10},
    calculate:{key:'result',expression:'value * 2'},
    condition:{expression:'value > 5'},
    repeat:{key:'total',count:5,expression:'total + 1'},
    network:{network:'mainnet'},
    output:{view:'auto',key:'result'}
  };
  return {id:uid(),type,name:TYPES[type].label,params:params[type]||{},next:null,otherwise:null,x:140,y:24+index*106};
}
export function createTemplate(kind='budget'){
  const kinds={budget:['start','budget','schedule','output','end'],network:['start','network','output','end'],counter:['start','input','calculate','output','end'],blank:['start','output','end']};
  const nodes=(kinds[kind]||kinds.budget).map((t,i)=>makeNode(t,i));
  nodes.forEach((n,i)=>n.next=nodes[i+1]?.id||null);
  const names={budget:'My ETH budget planner',network:'RH network reader',counter:'My first counter',blank:'An unfinished idea'};
  if(kind==='budget'){nodes[1].name='Set the ETH budget';nodes[2].name='Shape the run schedule';nodes[3].params.view='plan';nodes[3].name='Show my plan';}
  if(kind==='network'){nodes[1].name='Read Robinhood Chain';nodes[2].params.view='network';nodes[2].name='Show the network';}
  if(kind==='counter'){nodes[1].params={key:'count',value:0};nodes[1].name='Start from zero';nodes[2].params={key:'step',expression:'1'};nodes[2].name='Add one at a time';nodes[3].params.view='counter';nodes[3].params.key='count';nodes[3].name='Show my counter';}
  return {id:uid(),name:names[kind]||names.budget,template:kind,nodes,code:'',sketch:[],result:null,history:[],updatedAt:Date.now()};
}
export function expression(text,scope={}){
  if(typeof text!=='string'||text.length>220)throw new Error('Keep expressions under 220 characters.');
  const parts=text.match(/\d*\.?\d+(?:e[+-]?\d+)?|[A-Za-z_][A-Za-z_0-9]*|===|!==|==|!=|>=|<=|[+\-*/%()<>]/gi)||[];
  if(parts.join('')!==text.replace(/\s/g,''))throw new Error('Use numbers, variable names and arithmetic or comparison operators.');
  let i=0;
  function atom(){
    const t=parts[i++];
    if(t==='('){const n=compare();if(parts[i++]!==')')throw new Error('Close the expression with a matching parenthesis.');return n;}
    if(t==='+')return Number(atom());
    if(t==='-')return -Number(atom());
    if(t===undefined)throw new Error('Complete the expression.');
    if(/^(?:\d|\.)/.test(t))return Number(t);
    if(/^[A-Za-z_]\w*$/.test(t)){
      if(!Object.hasOwn(scope,t)||typeof scope[t]!=='number')throw new Error('The numeric input "'+t+'" is missing. Add an Input block before this block.');
      return scope[t];
    }
    throw new Error('Unexpected "'+t+'" in the expression.');
  }
  function product(){let a=atom();while(['*','/','%'].includes(parts[i])){const op=parts[i++],b=atom();if((op==='/'||op==='%')&&b===0)throw new Error('Division by zero. Change the input or expression.');a=op==='*'?a*b:op==='/'?a/b:a%b;}return a;}
  function sum(){let a=product();while(['+','-'].includes(parts[i])){const op=parts[i++],b=product();a=op==='+'?a+b:a-b;}return a;}
  function compare(){let a=sum();if(['>','<','>=','<=','==','===','!=','!=='].includes(parts[i])){const op=parts[i++],b=sum();a=op==='>'?a>b:op==='<'?a<b:op==='>='?a>=b:op==='<='?a<=b:op==='=='||op==='==='?a===b:a!==b;}return a;}
  const answer=compare();
  if(i!==parts.length)throw new Error('Check the order of the operators and parentheses.');
  if(typeof answer==='number'&&!Number.isFinite(answer))throw new Error('The expression did not produce a finite number.');
  return answer;
}
export function planBudget(p){
  const budget=Number(p.budget),runs=Number(p.runs),hours=Number(p.hours),feeBps=Number(p.feeBps),gasPerRun=Number(p.gasPerRun),ethUsd=Number(p.ethUsd);
  if(![budget,runs,hours,feeBps,gasPerRun,ethUsd].every(Number.isFinite))throw new Error('Every budget field must be a valid number.');
  if(budget<=0||budget>1000000)throw new Error('The total ETH budget must be greater than 0 and at most 1,000,000.');
  if(!Number.isInteger(runs)||runs<1||runs>100)throw new Error('Choose a whole number of runs between 1 and 100.');
  if(hours<=0||hours>8760)throw new Error('Duration must be greater than 0 and at most 8,760 hours.');
  if(feeBps<0||feeBps>1000||gasPerRun<0||ethUsd<=0||ethUsd>1e9)throw new Error('Use fees from 0 to 1,000 bps, non-negative gas and a scenario ETH price from 0 to 1 billion USD.');
  const gas=gasPerRun*runs;
  if(gas>=budget)throw new Error('The gas allowance uses the whole budget. Increase the budget or lower gas per run.');
  const available=(budget-gas)/(1+feeBps/10000);
  return {budget,runs,hours,feeBps,gasPerRun,ethUsd,gas,available,fees:available*feeBps/10000,perRun:available/runs,intervalMinutes:hours*60/runs,total:budget,usd:budget*ethUsd,schedule:Array.from({length:runs},(_,i)=>({run:i+1,offsetMinutes:i*hours*60/runs,amount:available/runs}))};
}
export function validateGraph(nodes){
  const errors=[],warnings=[];
  if(!Array.isArray(nodes)||nodes.length<2||nodes.length>25)return {errors:['Use between 2 and 25 blocks.'],warnings};
  const ids=new Set();
  for(const n of nodes){
    if(!n||!TYPES[n.type]||typeof n.id!=='string'||ids.has(n.id)){errors.push('Every block needs a unique ID and a supported type.');continue;}ids.add(n.id);
    if(!n.name||n.name.length>70)errors.push('Give each block a name of 1 to 70 characters.');
  }
  const starts=nodes.filter(n=>n.type==='start'),ends=nodes.filter(n=>n.type==='end');
  if(starts.length!==1)errors.push('Use exactly one Start block.');
  if(!ends.length)errors.push('Add an End block.');
  for(const n of nodes){
    if(n.type!=='end'&&!ids.has(n.next))errors.push(n.name+': connect the next block.');
    if(n.type==='condition'&&!ids.has(n.otherwise))errors.push(n.name+': choose a block for the false path.');
    if(['input','calculate','repeat'].includes(n.type)&&(!/^[a-zA-Z_][a-zA-Z_0-9]{0,29}$/.test(n.params?.key||'')||['__proto__','constructor','prototype'].includes(n.params?.key)))errors.push(n.name+': use a short variable name, starting with a letter.');
    if(n.type==='input'&&!Number.isFinite(Number(n.params.value)))errors.push(n.name+': enter a valid number.');
    if(n.type==='repeat'&&(!Number.isInteger(Number(n.params.count))||Number(n.params.count)<1||Number(n.params.count)>100))errors.push(n.name+': choose a whole repeat count from 1 to 100.');
    if(n.type==='budget'){try{planBudget(n.params);}catch(e){errors.push(n.name+': '+e.message);}}
    if(n.type==='network'&&!NETWORKS[n.params?.network])errors.push(n.name+': choose Mainnet or Testnet.');
  }
  if(errors.length)return {errors:[...new Set(errors)],warnings};
  const status=new Map(),reachable=new Set();
  function visit(id){
    if(status.get(id)===1){errors.push('This graph contains a cycle. Use the Repeat block for bounded repetition.');return;}
    if(status.get(id)===2)return;
    status.set(id,1);reachable.add(id);const n=nodes.find(x=>x.id===id);
    if(n.type!=='end'){visit(n.next);if(n.type==='condition')visit(n.otherwise);}
    status.set(id,2);
  }
  visit(starts[0].id);
  const unused=nodes.filter(n=>!reachable.has(n.id));
  if(unused.length)warnings.push(unused.length+' unused '+(unused.length===1?'block is':'blocks are')+' outside the path from Start.');
  return {errors:[...new Set(errors)],warnings};
}
export function applyNode(node,ctx){
  const p=node.params||{};
  if(node.type==='budget'){Object.assign(ctx,p);ctx.plan=undefined;}
  if(node.type==='input')ctx[p.key]=Number(p.value);
  if(node.type==='calculate')ctx[p.key]=expression(p.expression,ctx);
  if(node.type==='repeat'){
    if(!Object.hasOwn(ctx,p.key))ctx[p.key]=0;
    for(let i=0;i<Number(p.count);i++)ctx[p.key]=expression(p.expression,ctx);
  }
  if(node.type==='schedule')ctx.plan=planBudget(ctx);
  if(node.type==='condition')return expression(p.expression,ctx)?node.next:node.otherwise;
  if(node.type==='output'){
    const view=p.view==='auto'?(ctx.plan?'plan':ctx.network?'network':'value'):p.view;
    ctx.output={type:view,data:view==='plan'?ctx.plan:view==='network'?ctx.network:view==='counter'?{count:Number(ctx[p.key]||0),step:Number(ctx.step||1)}:{key:p.key||'result',value:ctx[p.key]??Object.fromEntries(Object.entries(ctx).filter(([k])=>k!=='output'))}};
    if(!ctx.output.data)throw new Error('There is no '+view+' result yet. Connect the matching block before Output.');
  }
  return node.next;
}
export async function readNetwork(key,signal){
  const network=NETWORKS[key];
  if(!network)throw new Error('Choose a supported Robinhood network.');
  const controller=new AbortController();
  const stop=()=>controller.abort();signal?.addEventListener('abort',stop,{once:true});
  const timer=setTimeout(stop,8500);
  try{
    const rpc=async(method,id)=>{
      const response=await fetch(network.rpc,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id,method,params:[]}),signal:controller.signal});
      if(!response.ok)throw new Error('Public RPC returned HTTP '+response.status+'. Try again later.');
      const data=await response.json();
      if(data.error||typeof data.result!=='string'||!/^0x[0-9a-f]+$/i.test(data.result))throw new Error('The public RPC could not return '+method+'. Try again later.');
      return parseInt(data.result,16);
    };
    const [chainId,blockNumber,gasPrice]=await Promise.all([rpc('eth_chainId',1),rpc('eth_blockNumber',2),rpc('eth_gasPrice',3)]);
    if(chainId!==network.chainId)throw new Error('RPC network mismatch. Expected chain '+network.chainId+', received '+chainId+'.');
    return {...network,blockNumber,gasGwei:gasPrice/1e9,checkedAt:Date.now()};
  }catch(e){if(controller.signal.aborted&&!signal?.aborted)throw new Error('The public RPC timed out. Nothing was sent or signed. Try again later.');throw e;}
  finally{clearTimeout(timer);signal?.removeEventListener('abort',stop);}
}
export function compileGraph(nodes,{networkAdapter=false}={}){
  const e=validateGraph(nodes);if(e.errors.length)return '// Fix the graph before building code.\n// '+e.errors.join('\n// ');
  const start=nodes.find(n=>n.type==='start');
  let code='// Nodecraft RH - exported JavaScript\n// Browser calculations only; no payments or signatures.\n';
  if(nodes.some(n=>n.type==='calculate'||n.type==='condition'||n.type==='repeat'))code+='\n'+expression.toString()+'\n';
  if(nodes.some(n=>n.type==='schedule'))code+='\n'+planBudget.toString()+'\n';
  if(nodes.some(n=>n.type==='network'))code+=networkAdapter?'\nconst readNetwork = network => window.nodra.readNetwork(network);\n':'\nconst NETWORKS = '+JSON.stringify(NETWORKS,null,2)+';\n'+readNetwork.toString()+'\n';
  code+='\nasync function main() {\n  const state = {};\n  let current = '+JSON.stringify(start.id)+';\n  let steps = 0;\n  while (current && steps++ < 100) {\n    switch (current) {\n';
  for(const n of nodes){
    const p=n.params||{};
    code+='      case '+JSON.stringify(n.id)+': // '+n.name.replace(/[\r\n]/g,' ')+'\n';
    if(n.type==='budget')code+='        Object.assign(state, '+JSON.stringify(p)+');\n';
    if(n.type==='input')code+='        state['+JSON.stringify(p.key)+'] = '+Number(p.value)+';\n';
    if(n.type==='calculate')code+='        state['+JSON.stringify(p.key)+'] = expression('+JSON.stringify(p.expression)+', state);\n';
    if(n.type==='repeat')code+='        state['+JSON.stringify(p.key)+'] ??= 0;\n        for (let i = 0; i < '+Number(p.count)+'; i++) state['+JSON.stringify(p.key)+'] = expression('+JSON.stringify(p.expression)+', state);\n';
    if(n.type==='schedule')code+='        state.plan = planBudget(state);\n';
    if(n.type==='network')code+='        state.network = await readNetwork('+JSON.stringify(p.network)+');\n';
    if(n.type==='output')code+='        console.log(state.plan ?? state.network ?? state['+JSON.stringify(p.key||'result')+'] ?? state);\n';
    code+='        current = '+(n.type==='end'?'null':n.type==='condition'?'expression('+JSON.stringify(p.expression)+', state) ? '+JSON.stringify(n.next)+' : '+JSON.stringify(n.otherwise):JSON.stringify(n.next))+';\n        break;\n';
  }
  return code+'    }\n  }\n  return state.plan ?? state.network ?? state;\n}\n\nconst result = await main();\nconsole.log(result);\n';
}
