import {
  randomBytes,
  createHash,
  createHmac,
  timingSafeEqual,
} from "node:crypto";
import { z } from "zod";
import { db } from "./db";
import { RequestError } from "./beta-access";
import { openConnector, sealConnector } from "./connectors";
import { sendRequest } from "./connectors-transport";

export const channels = z.enum([
  "telegram",
  "whatsapp",
  "messenger",
  "instagram",
  "facebook","x","linkedin","igpost",
]);
export type Channel = z.infer<typeof channels>;
type Link = {
  channel: Channel;
  account: string;
  token: string;
  secret: string;
  checked: string;
};
export type Incoming = {
  channel: Channel;
  account: string;
  peer: string;
  received: number;
};
const digest = (x: string) => createHash("sha256").update(x).digest("hex");
export const identity = (channel: Channel, account: string) =>
  "link-" + digest(channel + ":" + account);
export function authenticated(actual: string, expected: string) {
  return (
    !!expected &&
    timingSafeEqual(Buffer.from(digest(actual)), Buffer.from(digest(expected)))
  );
}
export function signed(raw: Buffer, signature: string) {
  const secret = process.env.META_APP_SECRET;
  return (
    !!secret &&
    authenticated(
      signature,
      "sha256=" + createHmac("sha256", secret).update(raw).digest("hex"),
    )
  );
}
export function meta() {
  const version = process.env.WHATSAPP_GRAPH_VERSION;
  if (!version || !/^v\d+\.\d+$/.test(version))
    throw new RequestError("Set the Graph API version.", 503);
  return "https://graph.facebook.com/" + version;
}
export async function remote(url: string, token: string, body?: object) {
  try {
    const r = await sendRequest(url, {
      method: body ? "POST" : "GET",
      headers: {
        ...(token ? { Authorization: "Bearer " + token } : {}),
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return await r.json();
  } catch {
    throw new RequestError(
      "Provider request failed. Check account permissions and token validity.",
      502,
    );
  }
}
export async function getLink(tenantId: string, channel: Channel) {
  const key = "channel:" + channel;
  const row = await db.job.findFirst({
    where: { tenantId, key, kind: "channel" },
  });
  return row ? openConnector<Link>(row.payload, tenantId, key) : undefined;
}
export async function connect(
  tenantId: string,
  userId: string,
  channel: Channel,
  token?: string,
  account?: string,
) {
  const old = await getLink(tenantId, channel);
  token = token || old?.token;
  account = account || old?.account;
  if (!token || !/^\S{10,3000}$/.test(token))
    throw new RequestError("Enter a valid token.");
  const secret = old?.secret || randomBytes(32).toString("hex");
  if(channel==="x"||channel==="linkedin"){
 const info=await remote(channel==="x"?"https://api.x.com/2/users/me":"https://api.linkedin.com/v2/userinfo",token)
 account=z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/).parse(channel==="x"?info.data?.id:info.sub)
 }else if (channel === "telegram") {
    if (!/^\d+:[\w-]+$/.test(token))
      throw new RequestError("Enter the token issued by BotFather.");
    const me = await remote(
      "https://api.telegram.org/bot" + token + "/getMe",
      "",
    );
    if (!me.ok || !me.result?.is_bot)
      throw new RequestError("Telegram rejected the token.");
    account = String(me.result.id);
  } else {
    if (!account || !/^\d+$/.test(account))
      throw new RequestError("Enter the numeric account ID.");
    const me = await remote(
      meta() +
        "/" +
        account +
        "?fields=" +
        (channel === "whatsapp"
          ? "id,display_phone_number"
          : (channel === "instagram"||channel==="igpost")
            ? "id,username"
            : "id,name"),
      token,
    );
    if (
      me.id !== account ||
      !(channel === "whatsapp"
        ? me.display_phone_number
        : (channel === "instagram"||channel==="igpost")
          ? me.username
          : me.name)
    )
      throw new RequestError("Account verification failed.");
  }
  if (old && account !== old.account)
    throw new RequestError("Disconnect the previous account first.");
  const key = "channel:" + channel,
    id = identity(channel, account);
  const payload = sealConnector(
    { token, account, channel, secret, checked: new Date().toISOString() },
    tenantId,
    key,
  );
  await db.$transaction([
    db.job.upsert({
      where: { tenantId_key: { tenantId, key } },
      create: {
        tenantId,
        key,
        id,
        kind: "channel",
        payload,
        status: "verified",
      },
      update: { payload, status: "verified" },
    }),
    db.record.create({
      data: {
        tenantId,
        kind: "audit",
        title: channel + " credentials verified",
        body: userId,
      },
    }),
  ]);
}
export async function transmit(
  tenantId: string,
  input: Incoming,
  text: string,
) {
  const { channel, account, peer, received } = input;
  if (!["telegram","messenger","instagram","whatsapp"].includes(channel)) throw new RequestError("Public channel only.");
  const link = await getLink(tenantId, channel);
  if (!link || link.account !== account)
    throw new RequestError("Original account unavailable.");
  if (channel !== "telegram" && Date.now() - received >= 86400000)
    throw new RequestError("Customer reply window closed.");
  if (text.length > 2000)
    throw new RequestError("Shorten reply to 2,000 characters.");
  const result =
    channel === "telegram"
      ? await remote(
          "https://api.telegram.org/bot" + link.token + "/sendMessage",
          "",
          { chat_id: peer, text },
        )
      : await remote(
          meta() + "/" + account + "/messages",
          link.token,
          channel === "whatsapp"
            ? {
                messaging_product: "whatsapp",
                to: peer,
                type: "text",
                text: { body: text },
              }
            : {
                recipient: { id: peer },
                message: { text },
                ...(channel === "messenger"
                  ? { messaging_type: "RESPONSE" }
                  : {}),
              },
        );
  const receipt =
    channel === "telegram"
      ? result.result?.message_id
      : channel === "whatsapp"
        ? result.messages?.[0]?.id
        : result.message_id;
  if (!receipt) throw new RequestError("Unconfirmed send.");
  return String(receipt);
}
