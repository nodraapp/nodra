export const nodraAuthor=Object.freeze({id:'nodra',name:'NODRA',bio:'Working little apps to start from. Open one, change the screens and make it your own.',url:'/author?id=nodra',appCount:4});
export function profileFields(input){
 if(typeof input.displayName!=='string'||typeof input.bio!=='string')throw Error('Enter a public name and a short bio.');
 const displayName=input.displayName.trim(),bio=input.bio.trim();
 if(displayName.length<2||displayName.length>50)throw Error('Use a public name with 2–50 characters.');
 if(bio.length>280)throw Error('Keep your bio under 280 characters.');
 return {displayName,bio};
}
export const authorSummary=row=>row?{id:row.id,name:row.display_name,bio:row.bio,url:'/author?id='+row.id}:null;
export const joinedAuthor=row=>row.author_id?{id:row.author_id,name:row.author_name,url:'/author?id='+row.author_id}:null;
