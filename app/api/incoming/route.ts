import { NextRequest } from "next/server";
import { db } from "../../../lib/db";
import {
  authenticated,
  signed,
  identity,
  getLink,
  type Channel,
} from "../../../lib/channels";
import { enqueue } from "../../../lib/beta-workflow";
import { limit, failure } from "../../../lib/beta-access";
const deny = () => new Response(null, { status: 403 });
export function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  if (
    q.get("hub.mode") !== "subscribe" ||
    !authenticated(
      q.get("hub.verify_token") || "",
      process.env.META_VERIFY_TOKEN || "",
    )
  )
    return deny();
  return new Response(q.get("hub.challenge"), {
    headers: { "Content-Type": "text/plain" },
  });
}
export async function POST(req: NextRequest) {
  try {
    if (Number(req.headers.get("content-length")) > 512000) return deny();
    const raw = Buffer.from(await req.arrayBuffer());
    if (raw.length > 512000) return deny();
    const bot = req.nextUrl.searchParams.get("bot");
    if (!bot && !signed(raw, req.headers.get("x-hub-signature-256") || ""))
      return deny();
    const body = JSON.parse(raw.toString());
    async function receive(
      channel: Channel,
      account: string,
      peer: string,
      id: string,
      text: string,
      received: number,
    ) {
      if (
        !/^\d+$/.test(account) ||
        !/^\d+$/.test(peer) ||
        !id ||
        typeof text !== "string" ||
        !text.trim() ||
        !Number.isFinite(received) ||
        received > Date.now() + 60000
      )
        return;
      const row = await db.job.findFirst({
        where: {
          id: identity(channel, account),
          kind: "channel",
          tenant: { mode: "live" },
        },
      });
      if (!row) return;
      const link = await getLink(row.tenantId, channel);
      if (
        !link ||
        link.account !== account ||
        (channel === "telegram" &&
          !authenticated(
            req.headers.get("x-telegram-bot-api-secret-token") || "",
            link.secret,
          ))
      )
        return;
      await limit("incoming:" + row.tenantId, 100);
      await enqueue(row.tenantId, [channel, account, peer, id].join(":"), {
        email: channel + ":" + account + ":" + peer,
        body: text.slice(0, 12000),
        incoming: { channel, account, peer, received },
      });
    }
    if (bot) {
      const row = await db.job.findUnique({
        where: { id: identity("telegram", bot) },
      });
      const link = row && (await getLink(row.tenantId, "telegram"));
      if (
        !link ||
        !authenticated(
          req.headers.get("x-telegram-bot-api-secret-token") || "",
          link.secret,
        )
      )
        return deny();
      const m = body.message;
      if (m?.chat?.type === "private" && !m.from?.is_bot)
        await receive(
          "telegram",
          bot,
          String(m.chat.id),
          String(m.message_id),
          m.text,
          m.date * 1000,
        );
    } else
      for (const e of body.entry || []) {
        if (body.object === "whatsapp_business_account")
          for (const c of e.changes || [])
            for (const m of c.value?.messages || [])
              await receive(
                "whatsapp",
                c.value.metadata.phone_number_id,
                m.from,
                m.id,
                m.text?.body,
                Number(m.timestamp) * 1000,
              );
        if (["page", "instagram"].includes(body.object))
          for (const m of e.messaging || [])
            if (!m.message?.is_echo && m.recipient?.id === e.id)
              await receive(
                body.object === "page" ? "messenger" : "instagram",
                e.id,
                m.sender.id,
                m.message?.mid,
                m.message?.text,
                Number(m.timestamp),
              );
      }
    return Response.json({ ok: true });
  } catch (e) {
    return failure(e);
  }
}
