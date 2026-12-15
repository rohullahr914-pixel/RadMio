import { NextRequest, NextResponse } from 'next/server';
import { actor, requireRole } from '../../../../../lib/beta-access';
import { connectMailbox } from '../../../../../lib/beta-gmail';

export async function GET(req: NextRequest) {
  let status = 'failed';
  try {
    const user = await actor(req);
    requireRole(user.role,'owner','admin');
    const pending = JSON.parse(req.cookies.get('radmio_oauth')?.value || '{}');
    const code = req.nextUrl.searchParams.get('code');
    if (code && pending.state && pending.state === req.nextUrl.searchParams.get('state') &&
      pending.userId === user.id && pending.tenantId === user.tenantId && user.tenant.mode === 'live') {
      await connectMailbox(user.tenantId,code,pending.verifier);
      status = 'connected';
    }
  } catch { /* OAuth errors never expose code, token, or upstream response. */ }
  const response=NextResponse.redirect(new URL(`/?gmail=${status}`,process.env.GOOGLE_REDIRECT_URI || req.url),303);
  response.cookies.set('radmio_oauth','',{path:'/api/beta/oauth',maxAge:0,httpOnly:true});
  return response;
}
