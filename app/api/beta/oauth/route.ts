import { createHash, randomBytes } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { actor, failure, limit, requireRole, RequestError } from '../../../../lib/beta-access';
import { authorization } from '../../../../lib/beta-gmail';
import { sameOrigin } from '../../../../lib/security';

export async function POST(req: NextRequest) {
  try {
    if (!sameOrigin(req)) throw new RequestError('Invalid origin.',403);
    const user = await actor(req);
    requireRole(user.role,'owner','admin');
    if (user.tenant.mode !== 'live') throw new RequestError('Gmail is only available in live workspaces.');
    await limit(`oauth:${user.id}`,5);
    const state = randomBytes(32).toString('base64url');
    const verifier = randomBytes(48).toString('base64url');
    const url = authorization(state,createHash('sha256').update(verifier).digest('base64url'));
    const response = NextResponse.json({url});
    response.cookies.set('radmio_oauth',JSON.stringify({state,verifier,userId:user.id,tenantId:user.tenantId}),{
      httpOnly:true,secure:new URL(process.env.GOOGLE_REDIRECT_URI!).protocol==='https:',sameSite:'lax',path:'/api/beta/oauth',maxAge:600,
    });
    return response;
  } catch (error) { return failure(error); }
}
