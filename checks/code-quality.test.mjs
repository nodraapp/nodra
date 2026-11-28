import test from 'node:test';
import assert from 'node:assert/strict';
import {validateJavaScript} from '../shared/guard.mjs';
test('code checks catch immutable reassignment before starting a preview',()=>{
 for(const code of ['const els={};els={a:1};','const n=1;n++;','const {n}={n:1};({n}={n:2});','const n=1;function change(){n=2;}'])assert.throws(()=>validateJavaScript(code),/Cannot reassign constant/);
});
test('mutable values, object properties and shadowed names remain valid',()=>{
 for(const code of ['let els={};els={a:1};','const els={};els.a=1;','const n=1;function change(n){n=2;}','for(const n of [1,2]){console.log(n)}','const result=await Promise.resolve(1);'])assert.doesNotThrow(()=>validateJavaScript(code));
});
