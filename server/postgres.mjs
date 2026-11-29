import pg from 'pg';
let pool;
export function getPool(){
 if(!process.env.DATABASE_URL)throw Error('Database is not configured.');
 const connection=new URL(process.env.DATABASE_URL);connection.searchParams.set('sslmode','verify-full');
 return pool??=new pg.Pool({connectionString:connection.href,max:4,idleTimeoutMillis:10000,connectionTimeoutMillis:15000});
}
export function translateSql(sql,args=[]){
 let index=0;
 const ignore=/^INSERT OR IGNORE /i.test(sql);
 let result=sql.replace(/^INSERT OR IGNORE /i,'INSERT ').replace(/\?/g,()=>{const value=args[index++];return '$'+index+(typeof value==='number'&&!Number.isInteger(value)?'::double precision':'');});
 if(ignore)result+=' ON CONFLICT DO NOTHING';
 return result;
}
// Keep the Sites handlers portable; the database remains a real Postgres store.
export function postgresAdapter(pool){
 return {async transaction(action){const client=await pool.connect();try{await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock(46630001)');const result=await action({prepare(sql){let args=[];return {bind(...values){args=values;return this;},async first(){return (await client.query(translateSql(sql,args),args)).rows[0]??null;},async all(){return {results:(await client.query(translateSql(sql,args),args)).rows};},async run(){return {meta:{changes:(await client.query(translateSql(sql,args),args)).rowCount}};}};}});await client.query('COMMIT');return result;}catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}},prepare(sql){let args=[];return {
  bind(...values){args=values;return this;},
  async execute(){
   const client=await pool.connect();
   const reserved=/^(INSERT OR IGNORE INTO (ai_builds|app_projects)|UPDATE app_projects)/i.test(sql);
   try{
    if(reserved){await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock(46630001)');}
    const result=await client.query(translateSql(sql,args),args);
    if(reserved)await client.query('COMMIT');
    return result;
   }catch(e){if(reserved)await client.query('ROLLBACK');throw e;}
   finally{client.release();}
  },
  async first(){return (await this.execute()).rows[0]??null;},
  async all(){return {results:(await this.execute()).rows};},
  async run(){return {meta:{changes:(await this.execute()).rowCount}};}
 };}};
}
