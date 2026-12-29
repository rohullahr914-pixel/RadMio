import { NextRequest, NextResponse } from 'next/server';
import { randomBytes } from 'node:crypto';
import { actor, failure, limit, RequestError, requireRole } from '../../../lib/beta-access';
import { sameOrigin } from '../../../lib/security';
import { changeConnector, marketplace, requireLive, sealConnector } from '../../../lib/connectors';
import { calendarAuthorize, calendarRedirect } from '../../../lib/connectors-adapters';

export const maxDuration=60;
const headers = { 'Cache-Control':'private, no-store' };

export async function GET(req:NextRequest) {
  try {
    const user=await actor(req);
    await limit('integration-view:'+user.id,60);
    return Response.json(await marketplace(user),{headers});
  } catch(error){ return failure(error); }
}

export async function POST(req:NextRequest) {
  try {
    if(!sameOrigin(req) || !req.headers.get('content-type')?.startsWith('application/json')) throw new RequestError('Invalid request.',403);
    const user=await actor(req);
    requireLive(user);
    await limit('integration-write:'+user.id,30);
    if(Number(req.headers.get('content-length'))>32768) throw new RequestError('Request too large.',413);
    const data=await req.json().catch(()=>null);
    if(data?.action==='calendar'){
      requireRole(user.role,'owner');
      await limit('calendar-link:'+user.id,5);
      const state=randomBytes(32).toString('base64url'), verifier=randomBytes(48).toString('base64url');
      const response=NextResponse.json({url:calendarAuthorize(state,verifier)},{headers});
      response.cookies.set('radmio_calendar',sealConnector({state,verifier,expires:Date.now()+600000},user.tenantId,'oauth:'+user.id),{
        httpOnly:true,sameSite:'lax',secure:calendarRedirect()?.startsWith('https:'),path:'/api/connectors/calendar/callback',maxAge:600,
      });
      return response;
    }
    return Response.json({message:await changeConnector(user,data)},{headers});
  } catch(error){ return failure(error); }
}
