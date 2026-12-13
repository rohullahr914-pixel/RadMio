import { NextRequest, NextResponse } from 'next/server';
import { randomBytes } from 'node:crypto';
import { db } from '../../../lib/db';
import { hash, verify, sameOrigin } from '../../../lib/security';
import { credentials, authFailure } from '../../../lib/auth';
export async function POST(req:NextRequest) {
 if(!sameOrigin(req)) return NextResponse.json({error:'Invalid origin'},{status:403});
 let b;
 try { b=await req.json(); } catch { return NextResponse.json({error:'Invalid request.'},{status:400}); }
 if(!b||!['register','login','demo','logout'].includes(b.action))return NextResponse.json({error:'Invalid authentication action.'},{status:400});
 try {
 if(b.action==='logout') { const id=req.cookies.get('radmio')?.value; if(id) await db.session.deleteMany({where:{id}}); const r=NextResponse.json({ok:true});r.cookies.delete('radmio');return r; }
 let user;
 if(b.action==='demo') {
 if(process.env.DEMO_MODE!=='true') return NextResponse.json({error:'Demo access is disabled. Create an account or sign in.'},{status:403});
 const tenant=await db.tenant.create({data:{name:'Acme Studio',users:{create:{email:`demo-${randomBytes(12).toString('hex')}@example.test`,password:hash(randomBytes(32).toString('hex'))}},records:{create:[{kind:'knowledge',title:'Plans & onboarding',body:'The Growth plan costs $299 per month for up to 10 seats. Annual billing includes a 15% discount. Onboarding takes 3 business days. A 14-day trial is available.'},{kind:'knowledge',title:'Support & security',body:'Support is available Monday to Friday, 9am–6pm UTC. Customer data is isolated by workspace. Enterprise security questions require human review.'}]}}});
 user=await db.user.findFirstOrThrow({where:{tenantId:tenant.id}});
 } else {
 const parsed=credentials.safeParse(b);
 if(!parsed.success)return NextResponse.json({error:parsed.error.issues[0].message,code:'VALIDATION_ERROR'},{status:400});
 const {email,password,company}=parsed.data;
 if(b.action==='register') {
 const passwordHash=hash(password);
 const token=randomBytes(32).toString('hex');
 await db.$transaction(async tx=>{
 const tenant=await tx.tenant.create({data:{name:company||'My workspace',users:{create:{email,password:passwordHash}}},include:{users:true}});
 await tx.session.create({data:{id:token,userId:tenant.users[0].id,expiresAt:new Date(Date.now()+86400000)}});
 });
 return signedIn(req,token);
 }else { user=await db.user.findUnique({where:{email}}); if(!user||!verify(password,user.password)) return NextResponse.json({error:'Email or password is incorrect.',code:'INVALID_CREDENTIALS'},{status:401}); }
 }
 const id=randomBytes(32).toString('hex');await db.session.create({data:{id,userId:user.id,expiresAt:new Date(Date.now()+86400000)}});
 return signedIn(req,id);
 }catch(error){const failure=authFailure(error);if(failure.status===503)console.error('RADMIO auth storage failure',{code:error&&typeof error==='object'&&'code' in error?String(error.code):'UNKNOWN'});return NextResponse.json({error:failure.error,code:failure.code},{status:failure.status});}
}
function signedIn(req:NextRequest,id:string){const res=NextResponse.json({ok:true});res.cookies.set('radmio',id,{httpOnly:true,sameSite:'lax',secure:req.nextUrl.protocol==='https:'||req.headers.get('x-forwarded-proto')==='https',maxAge:86400,path:'/'});return res;}
