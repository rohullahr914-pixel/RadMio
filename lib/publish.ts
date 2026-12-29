import {sendRequest,operatorUrl} from "./connectors-transport"
import { db } from "./db";
import { getLink, meta, remote } from "./channels";
import { RequestError } from "./beta-access";
import {createHash} from "node:crypto";
const fingerprint=(secret:string)=>createHash("sha256").update(secret).digest("hex");
export async function planPost(
  tenantId: string,
  userId: string,
  id: string,
  dueAt: Date,
  account: string,platform:"facebook"|"x"|"linkedin"|"igpost",image?:string,
) {
  if(platform==="igpost"&&!operatorUrl(image))throw new RequestError("Enter a public HTTPS JPEG URL without query parameters.")
 if(platform==="linkedin"&&!/^\d{6}$/.test(process.env.LINKEDIN_VERSION||""))throw new RequestError("Set the LinkedIn API version first.")
 const link = await getLink(tenantId, platform);
  if (!link || link.account !== account)
    throw new RequestError("Verify the publishing account in Integrations first.");
  const where = { tenantId, id, kind: "post", status: "approved" };
  const row = await db.job.findFirst({ where });
  if (!row) throw new RequestError("Approve this post first.", 409);
  await db.$transaction(async (tx) => {
    const result = await tx.job.updateMany({
      where,
      data: {
        dueAt,
        status: "scheduled",
        payload: JSON.stringify({
          ...JSON.parse(row.payload),
          account,platform,image,connection:fingerprint(link.secret),
          userId,
        }),
      },
    });
    if (!result.count) throw new RequestError("Post already scheduled.", 409);
    await tx.record.create({
      data: {
        tenantId,
        kind: "audit",
        title: "Marketing · scheduled public post",
        body: userId,
        meta: JSON.stringify({ id, account, platform,dueAt }),
      },
    });
  });
}
export async function publish(request = remote, transport = sendRequest, scope?:string) {
  await db.job.updateMany({
    where: {
      tenantId:scope, kind: "post",
      status: "publishing",
      dueAt: { lt: new Date(Date.now() - 120000) },
    },
    data: { status: "unconfirmed" },
  });
  const row = await db.job.findFirst({
    where: {
      tenantId:scope, kind: "post",
      status: "scheduled",
      dueAt: { lte: new Date() },
      tenant: { mode: "live" },
    },
    orderBy: { dueAt: "asc" },
  });
  if (!row) return;
  const { tenantId, id } = row,
    post = JSON.parse(row.payload);
  const where = { tenantId, id, kind: "post" };
  if (
    !(
      await db.job.updateMany({
        where: { ...where, status: "scheduled" },
        data: { status: "publishing", dueAt: new Date() },
      })
    ).count
  )
    return;
  let status = "blocked";
  try {
    const link = await getLink(tenantId,post.platform||"facebook");
    if (link && link.account === post.account && post.connection === fingerprint(link.secret)) {
      status = "unconfirmed";
      let receipt
 if(post.platform==='linkedin'){
 const response=await transport('https://api.linkedin.com/rest/posts',{method:'POST',headers:{Authorization:'Bearer '+link.token,'Content-Type':'application/json','LinkedIn-Version':process.env.LINKEDIN_VERSION!,'X-Restli-Protocol-Version':'2.0.0'},body:JSON.stringify({author:'urn:li:person:'+link.account,commentary:post.text,visibility:'PUBLIC',distribution:{feedDistribution:'MAIN_FEED',targetEntities:[],thirdPartyDistributionChannels:[]},lifecycleState:'PUBLISHED'})})
 receipt=response.headers.get('x-restli-id')
 }else if(post.platform==='x'){
 receipt=(await request('https://api.x.com/2/tweets',link.token,{text:post.text})).data?.id
 }else if(post.platform==='igpost'){
 const path=meta()+'/'+link.account
 const container=await request(path+'/media',link.token,{image_url:post.image,caption:post.text})
 if(container.id)receipt=(await request(path+'/media_publish',link.token,{creation_id:container.id})).id
 }else receipt=(await request(meta()+'/'+link.account+'/feed',link.token,{message:post.text})).id
 const result={id:receipt}
 if (typeof result.id === "string" && result.id) {
        post.publicationId = result.id;
        status = "published";
      }
    }
  } catch {
    status = "unconfirmed";
  }
  await db.$transaction([
    db.job.updateMany({
      where,
      data: { status, payload: JSON.stringify(post) },
    }),
    db.record.create({
      data: {
        tenantId,
        kind: "audit",
        title: "Marketing · "+post.platform+" "+status,
        body: post.userId,
        meta: JSON.stringify({ id, publicationId: post.publicationId }),
      },
    }),
  ]);
}
