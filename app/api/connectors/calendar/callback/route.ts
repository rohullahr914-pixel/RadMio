import { NextRequest, NextResponse } from 'next/server';
import { actor, limit, requireRole } from '../../../../../lib/beta-access';
import { openConnector, requireLive, saveProfile } from '../../../../../lib/connectors';
import { calendarRedirect, exchangeCalendar } from '../../../../../lib/connectors-adapters';

export async function GET(req:NextRequest) {
  const redirect=calendarRedirect();
  if(!redirect) return new Response(null,{status:503});
  let status='failed';
  try {
    const user=await actor(req);
    requireLive(user);
    requireRole(user.role,'owner');
    await limit('calendar-callback:'+user.id,8);
    const cookie=req.cookies.get('radmio_calendar')?.value||'';
    const pending=openConnector<{state:string;verifier:string;expires:number}>(cookie,user.tenantId,'oauth:'+user.id);
    const code=req.nextUrl.searchParams.get('code');
    if(pending.expires>Date.now() && code && pending.state===req.nextUrl.searchParams.get('state')){
      await saveProfile(user,await exchangeCalendar(code,pending.verifier));
      status='linked';
    }
  } catch { /* Discard upstream errors, OAuth codes and credentials. */ }
  const response=NextResponse.redirect(new URL('/?calendar='+status,redirect),303);
  response.headers.set('Referrer-Policy','no-referrer');
  response.headers.set('Cache-Control','no-store');
  response.cookies.set('radmio_calendar','',{maxAge:0,httpOnly:true,path:'/api/connectors/calendar/callback'});
  return response;
}
