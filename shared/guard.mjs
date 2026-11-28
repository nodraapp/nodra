import {parse} from 'acorn';
import {analyze} from 'eslint-scope';

export function validateJavaScript(source){
 const ast=parse(source,{ecmaVersion:'latest',sourceType:'script',allowAwaitOutsideFunction:true,ranges:true});
 const scopes=analyze(ast,{ecmaVersion:2024,sourceType:'script',impliedStrict:true,optimistic:true});
 for(const scope of scopes.scopes)for(const variable of scope.variables){
  const constant=variable.defs.some(def=>def.type==='Variable'&&def.parent.kind==='const');
  if(constant&&variable.references.some(ref=>ref.isWrite()&&!ref.init))throw new SyntaxError('Cannot reassign constant “'+variable.name+'”. Use let for a variable that changes.');
 }
 return ast;
}

export function artifactShape(value){
  if(!value||typeof value!=='object')throw new Error('The model did not return a tool.');
  for(const key of ['title','summary','html','css','js'])if(typeof value[key]!=='string')throw new Error('The generated tool is missing '+key+'.');
  if(!value.title.trim()||value.title.length>120||value.summary.length>1000)throw new Error('The tool metadata is invalid.');
  if(value.html.length+value.css.length+value.js.length>100000)throw new Error('The tool exceeds the preview size limit.');
  if(!value.html.trim()&&!value.js.trim())throw new Error('The tool has no interface or executable logic.');
  return {title:value.title,summary:value.summary,html:value.html,css:value.css,js:value.js,
    features:Array.isArray(value.features)?value.features.slice(0,8).map(x=>String(x).slice(0,300)):[],
    limitations:Array.isArray(value.limitations)?value.limitations.slice(0,8).map(x=>String(x).slice(0,300)):[]};
}
export function validateArtifact(value){const artifact=artifactShape(value);validateJavaScript(artifact.js);return artifact;}

export function guardJavaScript(source,guardName='__nodecraftLoopGuard'){
  const ast=validateJavaScript(source);
  const edits=[];
  function walk(node){
    if(!node||typeof node!=='object')return;
    if(['ForStatement','ForInStatement','ForOfStatement','WhileStatement','DoWhileStatement'].includes(node.type)){
      const b=node.body;
      if(b.type==='BlockStatement')edits.push({at:b.start+1,text:guardName+'();'});
      else edits.push({at:b.start,text:'{'+guardName+'();'},{at:b.end,text:'}'});
    }
    for(const value of Object.values(node))if(Array.isArray(value)){for(const child of value)if(child?.type)walk(child);}else if(value?.type)walk(value);
  }
  walk(ast);
  let code=source;
  for(const e of edits.sort((a,b)=>b.at-a.at))code=code.slice(0,e.at)+e.text+code.slice(e.at);
  return code;
}
