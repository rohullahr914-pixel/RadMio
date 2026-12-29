import {publish} from '../../../lib/publish'
import {schedule,work} from '../../../lib/automation';
import { timingSafeEqual } from 'node:crypto';
import { db } from '../../../lib/db';
import { runNext, syncMailbox } from '../../../lib/beta-workflow';

export const maxDuration=120;
export async function GET(req: Request) {
  const secret=process.env.CRON_SECRET;
  const expected=Buffer.from(`Bearer ${secret}`), actual=Buffer.from(req.headers.get('authorization') || '');
  if(!secret||expected.length!==actual.length||!timingSafeEqual(expected,actual))return new Response(null,{status:401});
  await schedule();
  const mailbox=await db.mailbox.findFirst({where:{tenant:{mode:'live'}},orderBy:{connectedAt:'asc'}});
  // Round-robin polling uses the schedule's minute rather than modifying connection time.
  const count=await db.mailbox.count({where:{tenant:{mode:'live'}}});
  const selected=count>1?await db.mailbox.findFirst({where:{tenant:{mode:'live'}},orderBy:{tenantId:'asc'},skip:Math.floor(Date.now()/60000)%count}):mailbox;
  if(selected) {
    try {await syncMailbox(selected.tenantId);}
    catch {await db.record.create({data:{tenantId:selected.tenantId,kind:'audit',title:'Mailbox sync failed',body:'Check Gmail under Integrations.'}});}
  }
  await Promise.all([runNext(),work(),publish()]);
  await db.session.deleteMany({where:{expiresAt:{lte:new Date()}}});
  await db.job.deleteMany({where:{kind:'turnClaim',dueAt:{lte:new Date()}}})
  await db.memory.deleteMany({where:{expiresAt:{lte:new Date()}}});
  await db.turn.deleteMany({where:{expiresAt:{lte:new Date()}}});
  await db.rateBucket.deleteMany({where:{expiresAt:{lt:new Date()}}});
  return Response.json({ok:true});
}
