// Called inside the existing guest-to-account transaction.
export async function transferAuthorProfile(client,from,to){
 const previous=(await client.query('SELECT id FROM author_profiles WHERE owner=$1',[from])).rows[0];if(!previous)return;
 const current=(await client.query('SELECT id FROM author_profiles WHERE owner=$1',[to])).rows[0];
 if(!current){await client.query('UPDATE author_profiles SET owner=$1 WHERE owner=$2',[to,from]);return;}
 await client.query('UPDATE author_profile_aliases SET author_id=$1 WHERE author_id=$2',[current.id,previous.id]);
 await client.query('INSERT INTO author_profile_aliases(alias_id,author_id) VALUES($1,$2) ON CONFLICT(alias_id) DO UPDATE SET author_id=EXCLUDED.author_id',[previous.id,current.id]);
 await client.query('DELETE FROM author_profiles WHERE owner=$1',[from]);
}
