import { NextRequest } from "next/server";
import { db } from "../../../lib/db";
import { channels, getLink, connect, remote } from "../../../lib/channels";
import {
  actor,
  requireRole,
  failure,
  limit,
  RequestError,
} from "../../../lib/beta-access";
import { sameOrigin } from "../../../lib/security";
import { encrypted } from "../../../lib/connectors";
import { z } from "zod";
export async function GET(req: NextRequest) {
  try {
    const u = await actor(req);
    requireRole(u.role, "owner");
    const ready = u.tenant.mode === "live" && encrypted();
    const links = await Promise.all(
      channels.options.map(async (channel) => {
        const link = ready ? await getLink(u.tenantId, channel) : undefined;
        const row =
          link &&
          (await db.job.findFirst({
            where: {
              tenantId: u.tenantId,
              kind: "channel",
              key: "channel:" + channel,
            },
            select: { status: true },
          }));
        return {
          channel,
          status: row?.status,
          account: link?.account,
          checked: link?.checked,
        };
      }),
    );
    return Response.json(
      {
        links,
        ready,
        meta: !!(process.env.META_APP_SECRET && process.env.META_VERIFY_TOKEN),
        url: process.env.CHANNEL_PUBLIC_URL,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    return failure(e);
  }
}
export async function POST(req: NextRequest) {
  try {
    if (!sameOrigin(req)) throw new RequestError("Invalid origin", 403);
    const u = await actor(req),
      tenantId = u.tenantId;
    requireRole(u.role, "owner");
    if (u.tenant.mode !== "live" || !encrypted())
      throw new RequestError(
        "Live workspace and connector encryption required.",
        403,
      );
    await limit("channels:" + tenantId, 12);
    const input = z
      .object({
        channel: channels,
        action: z.enum(["connect", "test", "remove", "subscribe"]),
        token: z.string().optional(),
        account: z.string().optional(),
      })
      .safeParse(await req.json().catch(()=>null));
    if (!input.success) throw new RequestError("Invalid channel settings.");
    const { channel, action, token, account } = input.data;
    const key = "channel:" + channel;
    if (action === "remove") {
      await db.$transaction([
        db.job.deleteMany({ where: { tenantId, key, kind: "channel" } }),
        db.record.create({
          data: {
            tenantId,
            kind: "audit",
            title: channel + " disconnected locally",
            body: u.id,
          },
        }),
      ]);
    } else if (action === "subscribe") {
      const link = await getLink(tenantId, "telegram"),
        url = process.env.CHANNEL_PUBLIC_URL;
      if (!link || !url || !/^https:\/\/[\w.-]+\/api\/incoming$/.test(url))
        throw new RequestError(
          "Set CHANNEL_PUBLIC_URL to your public HTTPS /api/incoming URL.",
        );
      const result = await remote(
        "https://api.telegram.org/bot" + link.token + "/setWebhook",
        "",
        {
          url: url + "?bot=" + link.account,
          secret_token: link.secret,
          allowed_updates: ["message"],
        },
      );
      if (!result.ok) throw new RequestError("Telegram subscription failed.");
      await db.record.create({
        data: {
          tenantId,
          kind: "audit",
          title: "Telegram webhook registered",
          body: u.id,
        },
      });
    } else {
      if (action === "test" && !(await getLink(tenantId, channel)))
        throw new RequestError("Connect first.");
      try {
        await connect(
          tenantId,
          u.id,
          channel,
          action === "connect" ? token : undefined,
          action === "connect" ? account : undefined,
        );
      } catch (e) {
        if (action === "test")
          await db.job.updateMany({
            where: { tenantId, key },
            data: { status: "check failed" },
          });
        throw e;
      }
    }
    return Response.json({ ok: true });
  } catch (e) {
    return failure(e);
  }
}
