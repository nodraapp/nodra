import test from 'node:test';
import assert from 'node:assert/strict';
import {gallery} from '../shared/gallery-catalog.mjs';
import {galleryApp,remixApp} from '../shared/gallery-apps.mjs';
import {inspectApp} from '../shared/app-model.mjs';
import {readRemixHandoff} from '../client/remix.mjs';
test('each gallery app has reachable, valid editable screens',()=>{
 assert.equal(new Set(gallery.map(a=>a.id)).size,gallery.length);
 for(const item of gallery){const app=galleryApp(item.id);assert.equal(app.screens.length,item.screens);assert.deepEqual(inspectApp(app),{errors:[],warnings:[]},item.id);}
 assert.throws(()=>galleryApp('missing'),/not found/);
});
test('remixes get independent identities and starting data without visitor runtime state',()=>{
 const original=galleryApp('task-board');original.runState={current:'summary',history:['welcome','board'],sharedState:{private:'visitor input'},screenStates:{}};
 const before=JSON.stringify(original),one=remixApp(original),two=remixApp(original);assert.notEqual(one.id,original.id);assert.notEqual(one.id,two.id);assert.equal(one.runState,undefined);
 one.screens[0].artifact.html='My edited screen';one.sharedState.tasks[0].name='My own task';assert.equal(JSON.stringify(original),before);assert.deepEqual(two.sharedState,original.sharedState);
});
test('a remix handoff must belong to this navigation and remain fresh',()=>{
 const payload={token:'one',createdAt:Date.now(),app:remixApp(galleryApp('workshop'))};assert.equal(readRemixHandoff('one',JSON.stringify(payload)).id,payload.app.id);
 assert.throws(()=>readRemixHandoff('two',JSON.stringify(payload)),/expired/);assert.throws(()=>readRemixHandoff('one','broken'),/could not be opened/);payload.createdAt-=1800001;assert.throws(()=>readRemixHandoff('one',JSON.stringify(payload)),/expired/);
});
