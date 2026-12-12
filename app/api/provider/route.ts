import { NextRequest, NextResponse } from 'next/server';
import { db } from '../../../lib/db';
import { sameOrigin } from '../../../lib/security';
import { aiConfig, draftResponse } from '../../../lib/ai';
export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return NextResponse.json({ error: 'Invalid origin' }, { status: 403 });
  const id = req.cookies.get('radmio')?.value;
  const session = id && await db.session.findFirst({ where: { id, expiresAt: { gt: new Date() } } });
  if (!session) return NextResponse.json({ error: 'Sign in required' }, { status: 401 });
  if (!aiConfig().key) return NextResponse.json({ error: 'No AI key configured. Add GROQ_API_KEY to the server environment.' }, { status: 400 });
  try {
    const start = Date.now();
    const result = await draftResponse('What is the workspace name?', [{ title: 'Connection test', body: 'The workspace name is RADMIO.' }]);
    return NextResponse.json({ ok: true, provider: result.provider, model: result.model, latencyMs: Date.now() - start, message: 'Live connection verified with a sample request.' });
  } catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : 'Connection failed' }, { status: 502 }); }
}
