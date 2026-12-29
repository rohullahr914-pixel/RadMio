import { NextRequest } from "next/server";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { parse } from "csv-parse/sync";
import {
  actor,
  failure,
  limit,
  RequestError,
  requireRole,
} from "../../../lib/beta-access";
import { sameOrigin } from "../../../lib/security";
import { db } from "../../../lib/db";
import { orchestrate, workload } from "../../../lib/orchestrator";
import { agentProfile } from "../../../lib/crew";
const product = z.object({
  sku: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9_-]{1,48}$/),
  name: z.string().trim().min(1).max(120),
  price: z.string().regex(/^\d{1,7}(\.\d{1,2})?$/),
  stock: z.string().regex(/^\d{1,6}$/),
});
const kinds = [
  "catalog",
  "batch",
  "order",
  "quote",
  "website",
  "employee",
  "department",
  "supplier",
  "invoice",
  "campaign",
  "post",
  "report",
] as const;
const str = z.string().trim().min(1);
const cmd = z.discriminatedUnion("action", [
  z.object({ action: z.literal("import"), data: str.max(100000) }),
  z.object({ action: z.literal("approve"), id: str, reject: z.boolean() }),
  z.object({
    action: z.literal("sale"),
    id: str,
    email: z.email(),
    quantity: z.number().int().positive().max(99999),
    quote: z.boolean(),
    key: z.uuid(),
  }),
  z.object({
    action: z.literal("save"),
    kind: z.enum([
      "website",
      "employee",
      "department",
      "supplier",
      "invoice",
      "campaign",
      "post",
    ]),
    name: str.max(150),
    text: str.max(18000),
    key: z.uuid(),
  }),
  z.object({
    action: z.literal("report"),
    question: str.max(1500),
    key: z.uuid(),
    agent: z.enum(["manager", "marketing", "receptionist"]),
  }),
  z.object({
    action: z.literal("audio"),
    id: str,
    language: z.enum(["en", "fa", "es", "fr", "ar"]),
    voice: z.enum([
      "manager",
      "sales",
      "support",
      "marketing",
      "operations",
      "receptionist",
    ]),
  }),
]);
export async function GET(req: NextRequest) {
  try {
    const u = await actor(req);
    requireRole(u.role, "owner", "admin");
    const rows = await db.job.findMany({
      where: { tenantId: u.tenantId, kind: { in: [...kinds] } },
      select: {
        id: true,
        kind: true,
        status: true,
        payload: true,
        createdAt: true,
      },
      orderBy: { createdAt: "desc" },
      take: 500,
    });
    return Response.json(
      {
        rows: rows.map(({ payload, ...r }) => ({
          ...r,
          ...JSON.parse(payload),
        })),
        voice: u.tenant.mode === "live" && !!process.env.ELEVENLABS_API_KEY,
      },
      { headers: { "Cache-Control": "private,no-store" } },
    );
  } catch (e) {
    return failure(e);
  }
}
export const maxDuration = 90;
export async function POST(req: NextRequest) {
  try {
    if (!sameOrigin(req)) throw new RequestError("Invalid origin", 403);
    const u = await actor(req),
      tenantId = u.tenantId;
    requireRole(u.role, "owner", "admin");
    await limit("business:" + tenantId, 30);
    if (Number(req.headers.get("content-length")) > 150000)
      throw new RequestError("File too large");
    const b = cmd.parse(await req.json().catch(() => null));
    const audit = (title: string) => ({
      tenantId,
      title,
      kind: "audit",
      body: u.id,
    });
    const create = (
      kind: string,
      key: string,
      data: object,
      status = "completed",
    ) => ({ tenantId, key, kind, status, payload: JSON.stringify(data) });
    if (b.action === "audio") {
      if (u.tenant.mode !== "live" || !process.env.ELEVENLABS_API_KEY)
        throw new RequestError("Requires ElevenLabs in live mode.");
      const row = await db.job.findFirst({
        where: { tenantId, id: b.id, kind: "report", status: "completed" },
      });
      if (!row) throw new RequestError("Report unavailable", 404);
      const { voiceId } = await agentProfile(tenantId, b.voice);
      const key = "audio:" + row.id + ":" + voiceId + ":" + b.language;
      let cached = await db.job.findUnique({
        where: { tenantId_key: { tenantId, key } },
      });
      if (!cached) {
        await limit("narrate:" + tenantId, 30, 86400);
        const text = JSON.parse(row.payload).text;
        if (text.length > 4500)
          throw new RequestError("Request a shorter report for narration.");
        const claim = await db.job.create({
          data: create("audio", key, {}, "running"),
        });
        try {
          const r = await fetch(
            "https://api.elevenlabs.io/v1/text-to-speech/" + voiceId,
            {
              method: "POST",
              redirect: "error",
              headers: {
                "xi-api-key": process.env.ELEVENLABS_API_KEY,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                text,
                model_id:
                  b.language === "fa" ? "eleven_v3" : "eleven_flash_v2_5",
                language_code: b.language,
              }),
              signal: AbortSignal.timeout(45000),
            },
          );
          if (!r.ok || !r.headers.get("content-type")?.startsWith("audio/"))
            throw Error();
          const bytes = Buffer.from(await r.arrayBuffer());
          if (!bytes.length) throw Error();
          cached = await db.job.update({
            where: { id: claim.id, tenantId },
            data: { status: "completed", payload: bytes.toString("base64") },
          });
        } catch {
          await db.job.deleteMany({
            where: { id: claim.id, tenantId, status: "running" },
          });
          throw new RequestError(
            "Narration failed. Your written report is saved.",
            502,
          );
        }
        await db.record.create({ data: audit("Report narrated " + row.id) });
      }
      if (cached.status !== "completed")
        throw new RequestError("Audio is being generated.", 409);
      return new Response(
        new Uint8Array(Buffer.from(cached.payload, "base64")),
        {
          headers: {
            "Content-Type": "audio/mpeg",
            "Cache-Control": "private,no-store",
          },
        },
      );
    }
    if (b.action === "report") {
      const stats = await workload(tenantId);
      const items = await db.job.findMany({
        where: {
          tenantId,
          kind: { in: ["catalog", "order", "campaign"] },
          status: "completed",
        },
        take: 40,
        orderBy: { createdAt: "desc" },
      });
      const facts = items.map((i) => ({
        kind: i.kind,
        ...JSON.parse(i.payload),
      }));
      const result = await orchestrate({
        tenantId,
        agent: b.agent,
        question: b.question,
        demo: u.tenant.mode === "demo",
        business: { stats, facts },
      });
      const text =
        "Database snapshot · " +
        Object.entries(stats)
          .map(([k, v]) => k + " " + v)
          .join(", ") +
        ".\nAI draft for review. No external action executed.\n" +
        result.answer;
      await db.$transaction([
        db.job.create({
          data: create("report", "report:" + b.key, {
            name: b.question,
            text,
            detail: JSON.parse(result.detail),
            facts,
            agent: b.agent,
          }),
        }),
        db.record.create({ data: audit("Report prepared " + b.key) }),
      ]);
    } else
      await db.$transaction(async (tx) => {
        if (b.action === "import") {
          let rows;
          try {
            rows = b.data.startsWith("[")
              ? JSON.parse(b.data)
              : parse(b.data, {
                  columns: true,
                  skip_empty_lines: true,
                  trim: true,
                  bom: true,
                });
          } catch {
            throw new RequestError("Invalid JSON or CSV");
          }
          const items = z.array(product).min(1).max(100).parse(rows);
          if (
            new Set(items.map((i) => i.sku)).size !== items.length ||
            (await tx.job.count({
              where: {
                tenantId,
                key: { in: items.map((i) => "sku:" + i.sku) },
              },
            }))
          )
            throw new RequestError("Duplicate SKU. No products imported.");
          await tx.job.create({
            data: create(
              "batch",
              "batch:" + randomUUID(),
              { name: "Product import", text: JSON.stringify(items, null, 2) },
              "pending",
            ),
          });
        } else if (b.action === "approve") {
          const where = {
            tenantId,
            id: b.id,
            kind: { in: ["batch", "employee", "post", "invoice"] },
            status: "pending",
          };
          const row = await tx.job.findFirst({ where });
          if (
            !row ||
            !(
              await tx.job.updateMany({
                where,
                data: { status: b.reject ? "rejected" : "approved" },
              })
            ).count
          )
            throw new RequestError("Already reviewed or unavailable", 409);
          if (!b.reject && row.kind === "batch") {
            const items = z
              .array(product)
              .parse(JSON.parse(JSON.parse(row.payload).text));
            await tx.job.createMany({
              data: items.map((i) => create("catalog", "sku:" + i.sku, i)),
            });
          }
        } else if (b.action === "sale") {
          const item = await tx.job.findFirst({
            where: { tenantId, id: b.id, kind: "catalog" },
          });
          if (!item) throw new RequestError("Select a product");
          const p = product.parse(JSON.parse(item.payload));
          if (+p.stock < b.quantity)
            throw new RequestError("Insufficient stock");
          if (
            !b.quote &&
            !(
              await tx.job.updateMany({
                where: { tenantId, id: b.id, payload: item.payload },
                data: {
                  payload: JSON.stringify({
                    ...p,
                    stock: String(+p.stock - b.quantity),
                  }),
                },
              })
            ).count
          )
            throw new RequestError("Stock changed. Refresh.", 409);
          const cents = Math.round(+p.price * 100) * b.quantity;
          await tx.job.create({
            data: create(b.quote ? "quote" : "order", "sale:" + b.key, {
              name: b.email,
              text:
                p.sku +
                " × " +
                b.quantity +
                " · USD " +
                (cents / 100).toFixed(2),
              cents,
              sku: p.sku,
              quantity: b.quantity,
            }),
          });
        } else
          await tx.job.create({
            data: create(
              b.kind,
              "save:" + b.key,
              { name: b.name, text: b.text },
              ["employee", "post", "invoice"].includes(b.kind)
                ? "pending"
                : "completed",
            ),
          });
        await tx.record.create({
          data: audit("Business " + b.action + ("id" in b ? " " + b.id : "")),
        });
      });
    return Response.json({ ok: true });
  } catch (e) {
    return failure(
      e instanceof z.ZodError
        ? new RequestError(
            "Check required fields. Product columns must be sku,name,price,stock as text.",
          )
        : e && typeof e === "object" && "code" in e && e.code === "P2002"
          ? new RequestError("Duplicate or concurrent request.", 409)
          : e,
    );
  }
}
