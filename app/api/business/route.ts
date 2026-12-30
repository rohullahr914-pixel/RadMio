import {searchSources} from "../../../lib/research"
import { planPost } from "../../../lib/publish";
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
import { narrate } from "../../../lib/narration";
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
  z.object({
    action: z.literal("schedule"),
    id: str,
    account:z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),platform:z.enum(["facebook","linkedin","x","igpost"]),image:z.string().max(1800).optional(),
    date: z.iso.datetime(),
  }),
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
        dueAt: true,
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
    if (b.action === "schedule") {
      if (u.tenant.mode !== "live" || u.role !== "owner")
        throw new RequestError(
          "Only live workspace owners can schedule posts.",
          403,
        );
      await planPost(tenantId, u.id, b.id, new Date(b.date), b.account,b.platform,b.image);
      return Response.json({ ok: true });
    }
    if (b.action === "audio") {
      if (u.tenant.mode !== "live" || !process.env.ELEVENLABS_API_KEY)
        throw new RequestError("Requires ElevenLabs in live mode.");
      const row = await db.job.findFirst({
        where: { tenantId, id: b.id, kind: "report", status: "completed" },
      });
      if (!row) throw new RequestError("Report unavailable", 404);
      return await narrate(tenantId, u.id, row, b);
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
        ...(i.kind==='order'
          ? (({sku,quantity,cents})=>({sku,quantity,cents}))(JSON.parse(i.payload))
          : JSON.parse(i.payload)),
      }));
      let evidence: { url: string; title: string; content: string }[] = [];
      if (b.agent === "receptionist") {
        if (u.tenant.mode !== "live" || !process.env.TAVILY_API_KEY)
          throw new RequestError(
            "Live source research requires TAVILY_API_KEY.",
          );
        evidence = await searchSources(b.question);
      }
      const result = await orchestrate({
        tenantId,
        agent: b.agent,
        question:
          b.agent === "marketing"
            ? b.question +
              " Include platform-specific captions, hashtags, a campaign idea and a clearly labelled image prompt."
            : b.question,
        demo: u.tenant.mode === "demo",
        business: { stats, facts, evidence },
      });
      const text =
        "Database snapshot · " +
        Object.entries(stats)
          .map(([k, v]) => k + " " + v)
          .join(", ") +
        ".\nAI draft for review. No external action executed.\n" +
        result.answer +
        (evidence.length
          ? "\nRetrieved sources · verify before use\n" +
            evidence.map((s) => s.title + " " + s.url).join("\n")
          : "");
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
