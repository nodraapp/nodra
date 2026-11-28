import {mkdir,readFile,writeFile,chmod,copyFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {resolve,join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {parseEnv} from 'node:util';
import {build} from 'esbuild';
if(process.platform!=='darwin')throw Error('This installer uses the owner macOS login session.');
const root=process.cwd(),label='app.nodra.local-backup',folder=join(homedir(),'Library/LaunchAgents'),file=join(folder,label+'.plist'),domain='gui/'+process.getuid();
const service=join(homedir(),'Library/Application Support/NODRA/backup-agent');
const xml=x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
const env={...parseEnv(await readFile(resolve(root,'.env.vercel.local'),'utf8')),...parseEnv(await readFile(resolve(root,'.env.operations.local'),'utf8'))};
if(!env.DATABASE_URL||!env.NODRA_BACKUP_KEY)throw Error('Local database and encryption settings are required.');
await build({entryPoints:['scripts/backup-agent.mjs'],outfile:'.sites-runtime/backup-agent.cjs',bundle:true,platform:'node',format:'cjs',target:'node24',external:['pg-native']});
const log=join(service,'service.log');
const plist=`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${label}</string>
<key>ProgramArguments</key><array><string>${xml(process.execPath)}</string><string>${xml(join(service,'backup-agent.cjs'))}</string></array>
<key>WorkingDirectory</key><string>${xml(service)}</string>
<key>StartCalendarInterval</key><dict><key>Hour</key><integer>12</integer><key>Minute</key><integer>15</integer></dict>
<key>ProcessType</key><string>Background</string><key>LowPriorityIO</key><true/>
<key>StandardOutPath</key><string>${xml(log)}</string><key>StandardErrorPath</key><string>${xml(log)}</string>
</dict></plist>\n`;
await writeFile('.sites-runtime/'+label+'.plist',plist,{mode:0o600});
if(!process.argv.includes('--install')){console.log('Prepared daily local backup: 12:15 system local time. Use --install to register the login agent.');process.exit(0);}
await mkdir(service,{recursive:true,mode:0o700});await chmod(service,0o700);await copyFile('.sites-runtime/backup-agent.cjs',join(service,'backup-agent.cjs'));await writeFile(join(service,'settings.json'),JSON.stringify({databaseUrl:env.DATABASE_URL,backupKey:env.NODRA_BACKUP_KEY}),{mode:0o600});await chmod(join(service,'settings.json'),0o600);await writeFile(log,'',{flag:'a',mode:0o600});await chmod(log,0o600);
await mkdir(folder,{recursive:true});let exists=false;try{const old=await readFile(file,'utf8');if(!old.includes(xml(resolve(root,'scripts/backup-local.mjs')))&&!old.includes(xml(join(service,'backup-agent.cjs'))))throw Error('A different project already uses the backup agent label.');exists=true;}catch(e){if(e.code!=='ENOENT')throw e;}
if(exists)spawnSync('/bin/launchctl',['bootout',domain+'/'+label],{encoding:'utf8'});
await writeFile(file,plist,{mode:0o600});await chmod(file,0o600);
const loaded=spawnSync('/bin/launchctl',['bootstrap',domain,file],{encoding:'utf8'});if(loaded.status!==0)throw Error('Could not register the local backup agent: '+loaded.stderr.trim());
const state=spawnSync('/bin/launchctl',['print',domain+'/'+label],{encoding:'utf8'});if(state.status!==0||!state.stdout.includes('backup-agent.cjs')||!state.stdout.includes('calendarinterval'))throw Error('The backup agent did not verify.');
const report={checkedAt:new Date().toISOString(),label,registered:true,dailyLocalTime:'12:15',payloadDestination:'Owner computer only',serviceDirectory:service,retainedCopies:7,runWhenUserLoggedIn:true,cloudBackupExport:false,plist:file};
await writeFile('qa/local-backup-schedule.json',JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
