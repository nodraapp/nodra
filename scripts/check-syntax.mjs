import {readdir} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
for(const dir of ['client','shared','worker','server','api','scripts'])for(const name of await readdir(dir))if(name.endsWith('.mjs')){
 const result=spawnSync(process.execPath,['--check',dir+'/'+name],{stdio:'inherit'});if(result.status)process.exit(result.status);
}
console.log('All application modules passed syntax checks.');
