import {scoped} from '../../../lib/scoped-db'
import {binding,checkOutput} from '../../../lib/gateway'
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { createHash, randomBytes } from 'node:crypto';
import { db } from '../../../lib/db';
import { actor, failure, limit, metadata, requireRole, RequestError } from '../../../lib/beta-access';
import { gmailConfigured } from '../../../lib/beta-gmail';
import { addDocument, extract, retrieve, restrictedSearch, pgvectorEnabled } from '../../../lib/beta-knowledge';
import { siteHosts } from '../../../lib/knowledge-web';
import { enqueue, runNext, sendApproved, stages, syncMailbox } from '../../../lib/beta-workflow';
import { sameOrigin } from '../../../lib/security';
import { aiConfig } from '../../../lib/ai';

export const maxDuration = 60;
const action = z.object({
  action:z.enum(['triage','enqueue','run','retry','sync','disconnect','search','stage','edit','review','send','member','invite']),
  id:z.string().max(200).optional(), key:z.uuid().optional(), email:z.email().optional(),
  body:z.string().trim().min(1).max(12000).optional(), value:z.string().max(100).optional(),
});
export async function GET(req: NextRequest) {
  try {
    const user=await actor(req), tenantId=user.tenantId;
    const [jobs,mailbox,members]=await Promise.all([
      db.job.findMany({where:{tenantId,kind:'inquiry'},select:{id:true,status:true,attempts:true,dueAt:true,error:true,createdAt:true},orderBy:{createdAt:'desc'},take:50}),
      db.mailbox.findUnique({where:{tenantId},select:{email:true,connectedAt:true}}),
      user.role==='owner'?db.user.findMany({where:{tenantId},select:{id:true,email:true,role:true}}):[],
    ]);
    const manager = ['owner', 'admin'].includes(user.role);
    const documents = req.nextUrl.searchParams.get('knowledge') === '1' ? await db.record.findMany({
      where: { tenantId, kind: { in: manager ? ['document', 'restrictedDocument'] : ['document'] } },
      select: { id: true, title: true, kind: true, body: true, status: true, meta: true, createdAt: true },
      orderBy: { createdAt: 'desc' }, take: 200,
    }) : undefined;
    return Response.json({jobs,mailbox,members,documents,sites:manager && !!siteHosts().length,
      pgvector:pgvectorEnabled(),role:user.role,mode:user.tenant.mode,gmailConfigured:gmailConfigured(),
      semantic:!!process.env.EMBEDDING_API_KEY,aiConfigured:!!aiConfig().key}, {headers:{'Cache-Control':'no-store'}});
  } catch(error){return failure(error);}
}

export async function POST(req: NextRequest) {
  try {
    if(!sameOrigin(req))throw new RequestError('Invalid origin.',403);
    const user=await actor(req),tenantId=user.tenantId,live=user.tenant.mode==='live';
    await limit(`beta:${user.id}`,30);
    if(req.headers.get('content-type')?.startsWith('multipart/form-data')){
      requireRole(user.role,'owner','admin','agent');
      if (Number(req.headers.get('content-length')) > 4_400_000) throw new RequestError('Upload a file of up to 4 MB.', 413);
      const form = await req.formData();
      const scope = form.get('scope') ?? 'workspace';
      if (scope !== 'workspace' && scope !== 'restricted') throw new RequestError('Invalid document access.');
      if (scope === 'restricted') requireRole(user.role, 'owner', 'admin');
      const file=form.get('file');
      if(!(file instanceof File))throw new RequestError('File required.');
      await limit(`document:${tenantId}`,10,3600);
      let body: string;
      try {body=await extract(file,live);} catch (error) {
        if(error instanceof RequestError)throw error;
        console.warn('RADMIO document parser rejected upload',error instanceof Error?error.name:'UnknownError');
        throw new RequestError('The document could not be parsed.');
      }
      const document=await addDocument(tenantId,file.name.slice(0,150).toWellFormed(),body,live,{
        restricted: scope === 'restricted', userId:user.id,
      });
      return Response.json({ok:true,id:document.id});
    }
    const parsed=action.safeParse(await req.json().catch(()=>null));
    if(!parsed.success)throw new RequestError('Invalid workspace action.');
    const b=parsed.data;
    requireRole(user.role,'owner','admin','agent','reviewer');
    if(b.action==='triage'){
 if(!b.id||!b.value||!['read','sales','support','human'].includes(b.value))throw new RequestError('Invalid assignment.')
 const where={tenantId,id:b.id,kind:'inquiry'}
 const row=await db.record.findFirst({where})
 if(!row)throw new RequestError('Inquiry unavailable.',404)
 const info=JSON.parse(row.meta);info.unread=false;if(b.value!=='read')info.assignee=b.value
 await db.$transaction([db.record.update({where:{...where,meta:row.meta},data:{meta:JSON.stringify(info)}}),db.record.create({data:{tenantId,kind:'audit',title:'Inbox triage · '+b.value,body:user.id,meta:JSON.stringify({id:b.id})}})])
 return Response.json({ok:true})
 }
    if(b.action==='search'){
      if(!b.body)throw new RequestError('Enter a query.');
      if (b.value && !['restricted','workspace'].includes(b.value)) throw new RequestError('Invalid search scope.');
      await limit(`document-search:${tenantId}`, 60);
      const sources = b.value === 'restricted' ? await restrictedSearch(user, b.body, live)
        : await retrieve(tenantId, b.body, live);
      return Response.json({ sources }, { headers: { 'Cache-Control': 'no-store' } });
    }
    if(b.action==='invite'){
      requireRole(user.role,'owner','admin');
      if(!live||!b.email||!['agent','reviewer'].includes(b.value||''))throw new RequestError('Choose a work email and role in a live workspace.');
      const token=randomBytes(32).toString('base64url');
      const key=createHash('sha256').update(token).digest('hex');
      await db.$transaction([
        db.job.create({data:{tenantId,key,kind:'invite',status:'issued',payload:JSON.stringify({email:b.email.toLowerCase(),role:b.value}),dueAt:new Date(Date.now()+86400000)}}),
        db.record.create({data:{tenantId,kind:'audit',title:'Team invitation created',body:user.id}}),
      ]);
      return Response.json({invite:token});
    }else if(b.action==='member'){
      requireRole(user.role,'owner');
      if(!b.id||!['agent','reviewer','admin'].includes(b.value||''))throw new RequestError('Select a member and role.');
      const changed=await db.user.updateMany({where:{id:b.id,tenantId,role:{not:'owner'}},data:{role:b.value}});
      if(!changed.count)throw new RequestError('Member not found or is a workspace owner.',404);
    }else if(b.action==='sync'||b.action==='disconnect'){
      requireRole(user.role,'owner','admin');
      if(!live)throw new RequestError('Gmail is only available in live workspaces.');
      if(b.action==='sync'){
        await limit(`mail-sync:${tenantId}`,4);
        return Response.json({ok:true,imported:await syncMailbox(tenantId)});
      }
      await db.mailbox.deleteMany({where:{tenantId}});
    }else if(b.action==='send'){
      requireRole(user.role,'owner','admin','reviewer');
      if(!live||!b.id)throw new RequestError('Live approval required.');
      await limit(`mail-send:${tenantId}`,10);
      await sendApproved(tenantId,b.id,user.id);
    }else if(b.action==='review'||b.action==='edit'){
      requireRole(user.role,'owner','admin','reviewer');
      if(!b.id)throw new RequestError('Approval required.');
      await scoped(user,async tx=>{
        const record=await tx.record.findFirst({where:{id:b.id,tenantId,kind:'approval',status:'pending'}});
        if(!record)throw new RequestError('Pending approval not found.',404);
        const info=metadata<{jobId?:string;inquiryId?: string;delivery?: string;edited?: boolean}>(record.meta);
        const editing=b.action==='edit';
        if(editing&&!b.body)throw new RequestError('Enter a reply.');
        if(!editing&&b.value!=='approved'&&b.value!=='rejected')throw new RequestError('Select approve or reject.');
        const status=editing?'pending':b.value!;
        const expires=Date.now()+30*60*1000;
        const job=status==='approved'&&info.jobId?await tx.job.findFirst({where:{tenantId,id:info.jobId,kind:'inquiry'}}):null;
        if(job)checkOutput(record.body);
        const stamp=job?binding(tenantId,record.id,record.body,job.payload,user.id,expires):undefined;
        const changed=await tx.record.updateMany({where:{id:record.id,tenantId,status:'pending',meta:record.meta,body:record.body},data:{
          status,body:editing?b.body:record.body,meta:JSON.stringify({...info,edited:info.edited||editing,reviewerId:user.id,binding:stamp,expires}),
        }});
        if(!changed.count)throw new RequestError('The draft changed. Refresh before reviewing.',409);
        if(!editing&&info.inquiryId)await tx.record.updateMany({where:{id:info.inquiryId,tenantId,kind:'inquiry'},data:{status:status==='rejected'?'rejected':info.delivery&&info.delivery!=='simulation'?'approved · ready to send':'demo delivered'}});
        await tx.record.create({data:{tenantId,kind:'audit',title:editing?'Reply edited':`Reply ${status}`,body:user.id,meta:JSON.stringify({approvalId:record.id})}});
      });
    }else{
      requireRole(user.role,'owner','admin','agent');
      if(b.action==='enqueue'){
        if(!b.key||!b.email||!b.body)throw new RequestError('Customer email and message are required.');
        await limit(`workflow:${tenantId}`,12);
        await enqueue(tenantId,b.key,{email:b.email.toLowerCase(),body:b.body});
      } else if(b.action==='run'){
        await limit(`worker:${tenantId}`,8);
        await runNext(tenantId);
      } else if(b.action==='retry'){
        if(!b.id)throw new RequestError('Workflow required.');
        await db.job.updateMany({where:{tenantId,id:b.id,status:'failed',kind:'inquiry'},data:{status:'queued',attempts:0,dueAt:new Date(),error:null}});
      } else if(b.action==='stage'){
        if(!b.id||!stages.includes(b.value||''))throw new RequestError('Invalid pipeline stage.');
        const changed=await db.record.updateMany({where:{tenantId,id:b.id,kind:'lead'},data:{status:b.value}});
        if(!changed.count)throw new RequestError('Lead not found.',404);
      }
    }
    if(!['review','edit','send','run'].includes(b.action))await db.record.create({data:{tenantId,kind:'audit',title:`Workspace action: ${b.action}`,body:user.id,meta:JSON.stringify({id:b.id,value:b.value})}});
    return Response.json({ok:true});
  }catch(error){return failure(error);}
}
