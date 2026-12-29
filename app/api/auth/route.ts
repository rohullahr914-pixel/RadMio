import {sessionId} from '../../../lib/security'
import { NextRequest, NextResponse } from 'next/server';
import { createHash, randomBytes } from 'node:crypto';
import { db } from '../../../lib/db';
import { hash, verify, sameOrigin } from '../../../lib/security';
import { credentials, authFailure } from '../../../lib/auth';
import { limit, RequestError } from '../../../lib/beta-access';
export async function POST(req:NextRequest) {
 if(!sameOrigin(req)) return NextResponse.json({error:'Invalid origin'},{status:403});
 let b;
 try { b=await req.json(); } catch { return NextResponse.json({error:'Invalid request.'},{status:400}); }
 if(!b||!['register','login','demo','logout'].includes(b.action))return NextResponse.json({error:'Invalid authentication action.'},{status:400});
 try {
 if(b.action!=='logout'){
 const address=req.headers.get('x-vercel-forwarded-for')?.split(',')[0]?.trim() || 'local';
 await limit(`auth:${address}`,30,300);
 if(typeof b.email==='string')await limit(`auth-email:${address}:${b.email.trim().toLowerCase().slice(0,254)}`,10,300);
 }
 if(b.action==='logout') { const id=req.cookies.get('radmio')?.value; if(id) await db.session.deleteMany({where:{id:sessionId(id)}}); const r=NextResponse.json({ok:true});r.cookies.delete('radmio');return r; }
 const prior=req.cookies.get('radmio')?.value;

 let user;
 if(b.action==='demo') {
 if(process.env.DEMO_MODE!=='true') return NextResponse.json({error:'Demo access is disabled. Create an account or sign in.'},{status:403});
 const tenant=await db.tenant.create({data:{mode:'demo',name:'Acme Studio',users:{create:{email:`demo-${randomBytes(12).toString('hex')}@example.test`,password:await hash(randomBytes(32).toString('hex'))}},records:{create:[{kind:'knowledge',title:'Plans & onboarding',body:'The Growth plan costs $299 per month for up to 10 seats. Annual billing includes a 15% discount. Onboarding takes 3 business days. A 14-day trial is available.'},{kind:'knowledge',title:'Support & security',body:'Support is available Monday to Friday, 9am–6pm UTC. Customer data is isolated by workspace. Enterprise security questions require human review.'}]}}});
 user=await db.user.findFirstOrThrow({where:{tenantId:tenant.id}});
 } else {
 const parsed=credentials.safeParse(b);
 if(!parsed.success)return NextResponse.json({error:parsed.error.issues[0].message,code:'VALIDATION_ERROR'},{status:400});
 const {email,password,company,invite}=parsed.data;
 if(b.action==='register') {
 if(!invite&&process.env.INVITE_ONLY==='true')return NextResponse.json({error:'This beta requires a workspace invitation.'},{status:403});
 const passwordHash=await hash(password);
 const token=randomBytes(32).toString('hex');
 await db.$transaction(async tx=>{
 let userId: string;
 if(invite){
   const key=createHash('sha256').update(invite).digest('hex');
   const invitation=await tx.job.findFirst({where:{key,kind:'invite',status:'issued',dueAt:{gt:new Date()},tenant:{mode:'live'}}});
   const details=invitation&&JSON.parse(invitation.payload);
   if(!invitation||details.email!==email||!['agent','reviewer'].includes(details.role))throw new RequestError('This invitation is invalid, expired, or for another email.');
   const claimed=await tx.job.updateMany({where:{id:invitation.id,tenantId:invitation.tenantId,status:'issued'},data:{status:'accepted'}});
   if(!claimed.count)throw new RequestError('This invitation has already been used.',409);
   const account=await tx.user.create({data:{tenantId:invitation.tenantId,email,password:passwordHash,role:details.role}});
   userId=account.id;
   await tx.record.create({data:{tenantId:invitation.tenantId,kind:'audit',title:'Team invitation accepted',body:account.id}});
 }else{
   const tenant=await tx.tenant.create({data:{name:company||'My workspace',users:{create:{email,password:passwordHash}}},include:{users:true}});
   userId=tenant.users[0].id;
 }
 await tx.session.create({data:{id:sessionId(token),userId,expiresAt:new Date(Date.now()+86400000)}});
 });
 if(prior)await db.session.deleteMany({where:{id:sessionId(prior)}});
 return signedIn(req,token);
 }else { user=await db.user.findUnique({where:{email}}); if(!await verify(password,user?.password??('s2:'+'0'.repeat(32)+':'+'0'.repeat(128)))||!user) return NextResponse.json({error:'Email or password is incorrect.',code:'INVALID_CREDENTIALS'},{status:401}); if(!user.password.startsWith('s2:'))await db.user.updateMany({where:{id:user.id,password:user.password},data:{password:await hash(password)}}); }
 }
 const id=randomBytes(32).toString('hex');await db.session.create({data:{id:sessionId(id),userId:user.id,expiresAt:new Date(Date.now()+86400000)}});
 if(prior)await db.session.deleteMany({where:{id:sessionId(prior)}});
 return signedIn(req,id);
 }catch(error){if(error instanceof RequestError)return NextResponse.json({error:error.message},{status:error.status});const failure=authFailure(error);if(failure.status===503)console.error('RADMIO auth storage failure',{code:error&&typeof error==='object'&&'code' in error?String(error.code):'UNKNOWN'});return NextResponse.json({error:failure.error,code:failure.code},{status:failure.status});}
}
function signedIn(req:NextRequest,id:string){const res=NextResponse.json({ok:true});res.cookies.set('radmio',id,{httpOnly:true,sameSite:'lax',secure:req.nextUrl.protocol==='https:'||req.headers.get('x-forwarded-proto')==='https',maxAge:86400,path:'/'});return res;}
