import { NextRequest, NextResponse } from 'next/server';
import { randomBytes } from 'node:crypto';
import { db } from '../../../lib/db';
import { hash, verify, sameOrigin } from '../../../lib/security';
export async function POST(req:NextRequest) {
 try {
 if(!sameOrigin(req)) return NextResponse.json({error:'Invalid origin'},{status:403});
 const b=await req.json();
 if(b.action==='logout') { const id=req.cookies.get('radmio')?.value; if(id) await db.session.deleteMany({where:{id}}); const r=NextResponse.json({ok:true});r.cookies.delete('radmio');return r; }
 let user;
 if(b.action==='demo') {
 if(process.env.DEMO_MODE!=='true') throw Error('Demo login disabled');
 const tenant=await db.tenant.create({data:{name:'Acme Studio',users:{create:{email:`demo-${randomBytes(12).toString('hex')}@example.test`,password:hash(randomBytes(32).toString('hex'))}},records:{create:[{kind:'knowledge',title:'Plans & onboarding',body:'The Growth plan costs $299 per month for up to 10 seats. Annual billing includes a 15% discount. Onboarding takes 3 business days. A 14-day trial is available.'},{kind:'knowledge',title:'Support & security',body:'Support is available Monday to Friday, 9am–6pm UTC. Customer data is isolated by workspace. Enterprise security questions require human review.'}]}}});
 user=await db.user.findFirstOrThrow({where:{tenantId:tenant.id}});
 } else {
 const email=String(b.email||'').trim().toLowerCase(),password=String(b.password||'');
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||password.length<12||password.length>128) throw Error('Use a valid email and a password of 12–128 characters');
 if(b.action==='register') {
 const tenant=await db.tenant.create({data:{name:String(b.company||'My workspace').slice(0,80),users:{create:{email,password:hash(password)}}}});
 user=await db.user.findFirstOrThrow({where:{tenantId:tenant.id}});
 }else { user=await db.user.findUnique({where:{email}}); if(!user||!verify(password,user.password)) throw Error('Invalid credentials'); }
 }
 const id=randomBytes(32).toString('hex');await db.session.create({data:{id,userId:user.id,expiresAt:new Date(Date.now()+86400000)}});
 const res=NextResponse.json({ok:true});res.cookies.set('radmio',id,{httpOnly:true,sameSite:'lax',secure:new URL(req.url).protocol==='https:',maxAge:86400,path:'/'});return res;
 }catch {return NextResponse.json({error:'Unable to sign in. Check credentials (12–128 character password), or use another email to register.'},{status:400});}
}
