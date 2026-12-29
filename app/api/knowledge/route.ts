import { NextRequest } from 'next/server';
import { z } from 'zod';
import { actor, failure, limit, requireRole, RequestError } from '../../../lib/beta-access';
import { addDocument, manageDocument, readCitation } from '../../../lib/beta-knowledge';
import { fetchSite } from '../../../lib/knowledge-web';
import { sameOrigin } from '../../../lib/security';

export const maxDuration = 60;
const id = z.string().trim().min(1).max(200);
const scope = z.enum(['restricted', 'workspace']);
const command = z.discriminatedUnion('action', [
  z.object({ action: z.literal('website'), url: z.string().trim().min(1).max(1500), scope }),
  z.object({ action: z.literal('access'), id, scope }),
  z.object({ action: z.literal('delete'), id }),
  z.object({ action: z.literal('citation'), id }),
]);

export async function POST(req: NextRequest) {
  try {
    if (!sameOrigin(req)) throw new RequestError('Invalid origin.', 403);
    const user = await actor(req);
    const { tenantId } = user;
    await limit('knowledge:' + user.id, 30);
    const parsed = command.safeParse(await req.json().catch(() => null));
    if (!parsed.success) throw new RequestError('Invalid knowledge request.');
    const input = parsed.data;
    if (input.action === 'citation') {
      requireRole(user.role, 'owner', 'admin', 'agent', 'reviewer');
      return Response.json({ source: await readCitation(tenantId, input.id) }, { headers: { 'Cache-Control': 'no-store' } });
    }
    requireRole(user.role, 'owner', 'admin');
    if (input.action === 'website') {
      if (user.tenant.mode !== 'live') throw new RequestError('Website imports require a live workspace.', 403);
      await limit('document:' + tenantId, 10, 3600);
      const site = await fetchSite(input.url);
      const doc = await addDocument(tenantId, site.title, site.text, true, {
        sourceUrl: site.url, restricted: input.scope === 'restricted', userId: user.id,
      });
      return Response.json({ id: doc.id });
    }
    await manageDocument(tenantId, input.id, input.action === 'access' ? input.scope : 'delete', user.id);
    return Response.json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
