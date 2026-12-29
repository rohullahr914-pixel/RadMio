import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { db } from '../../../lib/db';
import { actor, failure, limit, requireRole, RequestError } from '../../../lib/beta-access';
import { sameOrigin } from '../../../lib/security';
import { agentProfile, lastAnswer } from '../../../lib/crew';
import { languages, maxSpeech, sessionSeconds } from '../../../lib/voice-audio';
import { scribeToken, synthesize, usageCost, validVoice } from '../../../lib/voice-provider';

export const maxDuration = 60;
const agent = z.enum(['manager', 'sales', 'support', 'operations', 'marketing', 'receptionist']);
const session = z.string().min(1).max(100);
const action = z.discriminatedUnion('action', [
  z.strictObject({action: z.literal('start'), agent}),
  z.strictObject({action: z.literal('stop'), agent, session, seconds: z.number().int().min(0).max(sessionSeconds)}),
  z.strictObject({action: z.literal('speak'), agent, session,
    answer: z.string().min(1).max(maxSpeech), language: z.enum(Object.keys(languages) as [keyof typeof languages])}),
]);
const headers = {'Cache-Control': 'private, no-store, no-transform'};

export async function POST(req: NextRequest) {
  try {
    if (!sameOrigin(req)) throw new RequestError('Invalid origin.', 403);
    const user = await actor(req);
    if(process.env.NEXT_PUBLIC_ENABLE_LEGACY_CALLS!=='true') throw new RequestError('Use report narration.',403);
    requireRole(user.role, 'owner', 'admin', 'agent');
    if (user.tenant.mode !== 'live') throw new RequestError('Voice requires a live workspace.', 403);
    const {tenantId, id: userId} = user;
    await limit('voice:' + userId, 30);
    if (Number(req.headers.get('content-length')) > 12000) throw new RequestError('Request too large.', 413);
    const parsed = action.safeParse(await req.json().catch(() => null));
    if (!parsed.success) throw new RequestError('Invalid voice request.');
    const data = parsed.data;
    const usage = {tenantId, kind: 'voiceUsage', title: data.agent, body: userId};
    const audit = (title: string) => ({tenantId, kind: 'audit', title, body: userId, meta: JSON.stringify({agent: data.agent})});

    if (data.action === 'start') {
      validVoice((await agentProfile(tenantId, data.agent)).voiceId);
      await limit('scribe:' + tenantId, 6);
      await limit('scribe-day:' + tenantId, 48, 86400);
      const token = await scribeToken(req.signal);
      const [row] = await db.$transaction([
        db.record.create({data: {...usage, status: 'issued', meta: JSON.stringify({model: 'scribe_v2_realtime', cost: null})}}),
        db.record.create({data: audit('Voice session token issued')}),
      ]);
      return Response.json({token, session: row.id}, {headers});
    }
    const where = {...usage, id: data.session, status: 'issued'};
    const row = await db.record.findFirst({where});
    if (!row) throw new RequestError('Voice session unavailable.', 404);
    const age = Math.max(0, Math.ceil((Date.now() - row.createdAt.getTime()) / 1000));

    if (data.action === 'stop') {
      // Browser-reported connected time is not a billing source or a quota input.
      const seconds = Math.min(data.seconds, age);
      const cost = usageCost(process.env.ELEVENLABS_STT_USD_PER_HOUR, seconds / 3600);
      await db.record.updateMany({where, data: {status: 'closed',
        meta: JSON.stringify({model: 'scribe_v2_realtime', seconds, cost, source: 'browser'})}});
      return Response.json({ok: true}, {headers});
    }

    if (age > sessionSeconds + 15) throw new RequestError('Start a new voice session.', 409);
    const answer = await lastAnswer(tenantId, userId, data.agent);
    if (!answer || data.answer !== answer) throw new RequestError('The transcript changed. Review it in chat.', 409);
    const {voiceId} = await agentProfile(tenantId, data.agent);
    await limit('speech:' + tenantId, 20);
    await limit('speech-day:' + tenantId, 300, 86400);
    const {stream, model, characters} = await synthesize(voiceId, answer, data.language, req.signal);
    const cost = usageCost(process.env.ELEVENLABS_TTS_USD_PER_THOUSAND, characters / 1000);
    await db.record.create({data: {...usage, status: 'accepted',
      meta: JSON.stringify({characters, model, cost})}});
    return new Response(stream, {headers: {...headers, 'Content-Type': 'application/x-ndjson'}});
  } catch (error) {
    return failure(error);
  }
}
