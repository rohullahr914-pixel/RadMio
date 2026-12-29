import { db } from "./db";
import { agentProfile } from "./crew";
import { limit, RequestError } from "./beta-access";
export async function narrate(
  tenantId: string,
  userId: string,
  row: { id: string; payload: string },
  b: { language: string; voice: string },
) {
  if (!process.env.ELEVENLABS_API_KEY)
    throw new RequestError("Enable ElevenLabs first.");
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
      data: { tenantId, key, kind: "audio", payload: "{}", status: "running" },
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
            model_id: b.language === "fa" ? "eleven_v3" : "eleven_flash_v2_5",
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
    await db.record.create({
      data: {
        tenantId,
        kind: "audit",
        title: "Report narrated " + row.id,
        body: userId,
      },
    });
  }
  if (cached.status !== "completed")
    throw new RequestError("Audio is being generated.", 409);
  return new Response(new Uint8Array(Buffer.from(cached.payload, "base64")), {
    headers: {
      "Content-Type": "audio/mpeg",
      "Cache-Control": "private,no-store",
    },
  });
}
