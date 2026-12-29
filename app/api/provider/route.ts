import {authorize} from '../../../lib/gateway'
import {sessionId} from '../../../lib/security'
import { NextRequest, NextResponse } from 'next/server';
import { db } from '../../../lib/db';
import { sameOrigin } from '../../../lib/security';
import { aiConfig, draftResponse } from '../../../lib/ai';
import { limit, failure } from '../../../lib/beta-access';
export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return NextResponse.json({ error: 'Invalid origin' }, { status: 403 });
  const id = req.cookies.get('radmio')?.value;
  const session = id && await db.session.findFirst({ where:{id:sessionId(id),expiresAt: { gt: new Date() } },include:{user:{include:{tenant:true}}} });
  if (!session) return NextResponse.json({ error: 'Sign in required' }, { status: 401 });
  if(session.user.tenant.mode!=='live'||!['owner','admin'].includes(session.user.role))return NextResponse.json({error:'Live workspace administrator required.'},{status:403});
  try { await limit(`provider:${session.user.tenantId}`,5); } catch(error) { return failure(error); }
  if (!aiConfig().key) return NextResponse.json({ error: 'No AI key configured. Add GROQ_API_KEY to the server environment.' }, { status: 400 });
  try {
    const start = Date.now();
    await authorize(session.user.tenantId,"support","draft",session.user.id);
    const result = await draftResponse('What is the workspace name?', [{ title: 'Connection test', body: 'The workspace name is RADMIO.' }]);
    return NextResponse.json({ ok: true, provider: result.provider, model: result.model, latencyMs: Date.now() - start, message: 'Live connection verified with a sample request.' });
  } catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : 'Connection failed' }, { status: 502 }); }
}
