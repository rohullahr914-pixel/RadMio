import {sessionId} from './security'
import { createHash } from 'node:crypto';
import type { NextRequest } from 'next/server';
import { db } from './db';

export class RequestError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

export async function actor(req: NextRequest) {
  const id = req.cookies.get('radmio')?.value;
  const session = id && await db.session.findFirst({
    where:{id:sessionId(id),expiresAt: { gt: new Date() } },
    include: { user: { include: { tenant: true } } },
  });
  if (!session) throw new RequestError('Sign in required.', 401);
  return session.user;
}

export function requireRole(role: string, ...allowed: string[]) {
  if (!allowed.includes(role)) throw new RequestError('Your workspace role cannot perform this action.', 403);
}

export async function limit(key: string, max: number, seconds = 60) {
  const window = Math.floor(Date.now() / (seconds * 1000));
  const id = createHash('sha256').update(`${key}:${seconds}:${window}`).digest('hex');
  const bucket = await db.rateBucket.upsert({
    where: { id }, update: { count: { increment: 1 } },
    create: { id, expiresAt: new Date((window + 1) * seconds * 1000) },
  });
  if (bucket.count > max) throw new RequestError('Too many requests. Try again shortly.', 429);
}

export function metadata<T>(raw: string): T {
  return JSON.parse(raw) as T;
}

export function failure(error: unknown) {
  if (error instanceof RequestError) return Response.json({ error: error.message }, { status: error.status });
  console.error('RADMIO beta request failed', error instanceof Error ? error.name : 'UnknownError');
  return Response.json({ error: 'The service could not complete this request.' }, { status: 503 });
}
