import {normalizeApp,inspectApp} from './app-model.mjs';
import {galleryCategories} from './gallery-catalog.mjs';
export function gallerySettings(input,prior={}){
 if(input.listedInGallery!==undefined&&typeof input.listedInGallery!=='boolean')throw Error('Choose whether to list the app in the gallery.');
 const listed=input.listedInGallery===undefined?!!prior.gallery_listed_at:input.listedInGallery===true;
 const description=input.galleryDescription===undefined?(prior.gallery_description||''):String(input.galleryDescription).trim();
 const category=input.galleryCategory===undefined?(prior.gallery_category||'Everyday tools'):String(input.galleryCategory);
 if(description.length>220)throw Error('Keep the gallery description under 220 characters.');
 if(listed&&description.length<12)throw Error('Describe your gallery app in 12–220 characters.');
 if(!galleryCategories.includes(category))throw Error('Choose an available gallery category.');
 return {listedAt:listed?(prior.gallery_listed_at||Date.now()):null,description,category};
}
export function publicSnapshot(source,publicId,includeStartingData=false){
 const app=normalizeApp(source),check=inspectApp(app);
 if(check.errors.length)throw Error(check.errors.join(' '));
 app.id=publicId;
 delete app.runState;
 if(!includeStartingData){app.sharedState={};for(const screen of app.screens)screen.state={};}
 return app;
}
