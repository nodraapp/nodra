import {DatabaseSync} from 'node:sqlite';
export function d1Adapter(db){return {async transaction(action){db.exec('BEGIN IMMEDIATE');try{const result=await action(d1Adapter(db));db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}},prepare(sql){let args=[];return {bind(...values){args=values;return this;},async first(){return db.prepare(sql).get(...args)||null;},async all(){return {results:db.prepare(sql).all(...args)};},async run(){const r=db.prepare(sql).run(...args);return {meta:{changes:Number(r.changes)}};}};}};}
export {DatabaseSync};
