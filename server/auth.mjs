import {betterAuth} from 'better-auth';
import {anonymous} from 'better-auth/plugins';
import {getPool} from './postgres.mjs';
import {transferGuest} from './accounts.mjs';
let auth;
export function getAuth(){
 return auth??=betterAuth({
  appName:'NODRA',
  baseURL:process.env.BETTER_AUTH_URL,
  trustedOrigins:['https://www.nodraapp.xyz','https://nodraapp.xyz','https://nodra-jade.vercel.app',...(process.env.VERCEL_URL?['https://'+process.env.VERCEL_URL]:[])],
  secret:process.env.BETTER_AUTH_SECRET,
  database:getPool(),
  emailAndPassword:{enabled:true,minPasswordLength:12,maxPasswordLength:128,revokeSessionsOnPasswordReset:true},
  advanced:{ipAddress:{ipAddressHeaders:['x-vercel-forwarded-for']}},
  session:{expiresIn:60*60*24*30,updateAge:60*60*24},
  plugins:[anonymous({disableDeleteAnonymousUser:true,onLinkAccount:transferGuest})],
  rateLimit:{enabled:true,window:60,max:40,storage:'database'},
 });
}
