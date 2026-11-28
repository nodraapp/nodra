import test from 'node:test';
import assert from 'node:assert/strict';
import {expression,planBudget,validateGraph,createTemplate,makeNode,applyNode,compileGraph} from '../client/engine.mjs';

test('budget includes all allowances without overspending',()=>{
  for(const budget of [0.0001,0.2,1,3.175])for(const runs of [1,7,20,100]){
    const p=planBudget({budget,runs,hours:4,feeBps:25,gasPerRun:0.0000001,ethUsd:3000});
    assert.ok(Math.abs(p.available+p.fees+p.gas-budget)<1e-12);
    assert.ok(Math.abs(p.schedule.reduce((sum,r)=>sum+r.amount,0)-p.available)<1e-12);
    assert.equal(p.schedule.length,runs);
    assert.ok(p.schedule.at(-1).offsetMinutes<240);
  }
  assert.throws(()=>planBudget({budget:0.001,runs:20,hours:4,feeBps:25,gasPerRun:0.001,ethUsd:3000}),/whole budget/);
  assert.throws(()=>planBudget({budget:0.2,runs:2.5,hours:4,feeBps:25,gasPerRun:0.000001,ethUsd:3000}),/whole number/);
});
test('expressions have deterministic arithmetic and reject executable input',()=>{
  assert.equal(expression('(value + 5) / 2',{value:3}),4);
  assert.equal(expression('value > 5',{value:6}),true);
  assert.equal(expression('-2 * -3 + 1'),7);
  assert.throws(()=>expression('missing * 2'),/missing/);
  assert.throws(()=>expression('1 / 0'),/zero/);
  assert.throws(()=>expression('fetch("https://example.com")'),/numbers/);
  assert.throws(()=>expression('constructor'),/missing/);
});
test('graph validation rejects cycles and both missing branch paths',()=>{
  const p=createTemplate('budget');
  assert.deepEqual(validateGraph(p.nodes).errors,[]);
  p.nodes[2].next=p.nodes[1].id;
  assert.match(validateGraph(p.nodes).errors.join(' '),/cycle/);
  const q=createTemplate('blank'),c=makeNode('condition');
  c.next=q.nodes.at(-1).id;q.nodes[0].next=c.id;q.nodes.push(c);
  assert.match(validateGraph(q.nodes).errors.join(' '),/false path/);
});
test('templates reach consistent serializable outputs',()=>{
  for(const kind of ['budget','counter','blank']){
    const p=createTemplate(kind),ctx={};let id=p.nodes[0].id;
    for(let count=0;id&&count<20;count++)id=applyNode(p.nodes.find(n=>n.id===id),ctx);
    assert.doesNotThrow(()=>JSON.stringify(ctx.output));
    assert.equal(ctx.output.type,kind==='budget'?'plan':kind==='counter'?'counter':'value');
  }
});
test('generated JavaScript is self-contained and preserves the budget math',async()=>{
  const p=createTemplate('budget'),source=compileGraph(p.nodes);
  const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
  const result=await new AsyncFunction(source+'\nreturn result;')();
  assert.equal(result.runs,20);assert.equal(result.budget,0.2);
  assert.ok(Math.abs(result.available+result.fees+result.gas-0.2)<1e-12);
});
test('bounded repeat and true/false decisions use the same state',()=>{
  const r=makeNode('repeat');r.params={key:'total',count:5,expression:'total + 2'};
  const ctx={};applyNode(r,ctx);assert.equal(ctx.total,10);
  const c=makeNode('condition');c.params.expression='total > 8';c.next='yes';c.otherwise='no';
  assert.equal(applyNode(c,ctx),'yes');ctx.total=3;assert.equal(applyNode(c,ctx),'no');
});
