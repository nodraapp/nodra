import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {encryptSnapshot,decryptSnapshot} from '../server/backup.mjs';
test('encrypted backups round-trip and reject modified ciphertext or a different key',()=>{
 const prior=process.env.NODRA_BACKUP_KEY;process.env.NODRA_BACKUP_KEY=randomBytes(32).toString('base64');
 try{
  const snapshot={format:'nodra.backup.v1',tables:[{name:'user',rows:[{id:'synthetic',email:'fixture@example.test'}]}]},one=encryptSnapshot(snapshot),two=encryptSnapshot(snapshot);
  assert.deepEqual(decryptSnapshot(one),snapshot);assert.notEqual(one.nonce,two.nonce);assert.notEqual(one.body,two.body);
  assert.ok(!JSON.stringify(one).includes('fixture@example.test'));
  const altered=Buffer.from(one.body,'base64');altered[0]^=1;assert.throws(()=>decryptSnapshot({...one,body:altered.toString('base64')}));
  process.env.NODRA_BACKUP_KEY=randomBytes(32).toString('base64');assert.throws(()=>decryptSnapshot(one));
 }finally{if(prior===undefined)delete process.env.NODRA_BACKUP_KEY;else process.env.NODRA_BACKUP_KEY=prior;}
});
