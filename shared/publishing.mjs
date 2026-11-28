import {normalizeApp,inspectApp} from './app-model.mjs';
export function publicSnapshot(source,publicId,includeStartingData=false){
 const app=normalizeApp(source),check=inspectApp(app);
 if(check.errors.length)throw Error(check.errors.join(' '));
 app.id=publicId;
 delete app.runState;
 if(!includeStartingData){app.sharedState={};for(const screen of app.screens)screen.state={};}
 return app;
}
