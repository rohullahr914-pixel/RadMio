import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { db } from './db';
import { RequestError } from './beta-access';

const scopes = ['https://www.googleapis.com/auth/gmail.readonly', 'https://www.googleapis.com/auth/gmail.send'];
export function gmailConfigured() {
  return !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.GOOGLE_REDIRECT_URI && /^[a-f0-9]{64}$/i.test(process.env.MAIL_TOKEN_KEY || ''));
}
function key() {
  if (!gmailConfigured()) throw new RequestError('Gmail OAuth is not configured.', 503);
  return Buffer.from(process.env.MAIL_TOKEN_KEY!, 'hex');
}
export function seal(value: string, tenantId: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  cipher.setAAD(Buffer.from(tenantId));
  return Buffer.concat([iv, cipher.update(value), cipher.final(), cipher.getAuthTag()]).toString('base64url');
}
function open(value: string, tenantId: string) {
  const bytes = Buffer.from(value, 'base64url');
  const cipher = createDecipheriv('aes-256-gcm', key(), bytes.subarray(0, 12));
  cipher.setAAD(Buffer.from(tenantId));
  cipher.setAuthTag(bytes.subarray(-16));
  return Buffer.concat([cipher.update(bytes.subarray(12, -16)), cipher.final()]).toString();
}
export function authorization(state: string, challenge: string) {
  key();
  const query = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!, redirect_uri: process.env.GOOGLE_REDIRECT_URI!,
    response_type: 'code', access_type: 'offline', prompt: 'consent', scope: scopes.join(' '),
    state, code_challenge: challenge, code_challenge_method: 'S256',
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${query}`;
}
async function tokens(params: Record<string, string>) {
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', signal: AbortSignal.timeout(10000),
    body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID!, client_secret: process.env.GOOGLE_CLIENT_SECRET!, ...params }),
  });
  if (!response.ok) throw new RequestError('Google authorization failed. Reconnect the mailbox if access expired.', 502);
  return response.json() as Promise<{access_token: string; refresh_token?: string; scope?: string}>;
}
export async function gmail(token: string, endpoint: string, body?: object) {
  const response = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/${endpoint}`, {
    method: body ? 'POST' : 'GET', signal: AbortSignal.timeout(12000), cache: 'no-store',
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) throw new RequestError(`Gmail request failed (HTTP ${response.status}).`, 502);
  return response.json();
}
export async function connectMailbox(tenantId: string, code: string, verifier: string) {
  const token = await tokens({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: process.env.GOOGLE_REDIRECT_URI! });
  if (!token.refresh_token || !scopes.every(scope => token.scope?.split(' ').includes(scope))) throw new RequestError('Grant both Gmail permissions and reconnect.');
  const profile = await gmail(token.access_token, 'profile');
  const email = String(profile.emailAddress).toLowerCase();
  const existing=await db.mailbox.findUnique({where:{tenantId},select:{email:true,connectedAt:true}});
  const encryptedToken = seal(token.refresh_token, tenantId);
  await db.$transaction([
    db.mailbox.upsert({ where: { tenantId }, create: {tenantId, email, encryptedToken}, update: {email, encryptedToken, pageToken:null,connectedAt: existing?.email===email?existing.connectedAt:new Date()} }),
    db.record.create({data:{tenantId, kind:'audit', title:'Gmail connected', body:email}}),
  ]);
}
export async function mailboxToken(tenantId: string) {
  const mailbox = await db.mailbox.findUnique({where:{tenantId}});
  if (!mailbox) throw new RequestError('Connect a Gmail mailbox first.');
  const refresh_token = open(mailbox.encryptedToken, tenantId);
  const token = await tokens({ grant_type: 'refresh_token', refresh_token });
  return { mailbox, token: token.access_token };
}
export type Inquiry = { incoming?:import("./channels").Incoming; email: string; body: string; subject?: string; threadId?: string; messageId?: string; mailbox?: string };

export function replyMime(input: Inquiry, from: string, body: string, id: string) {
  if (!/^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/.test(input.email) || /[\r\n]/.test(from)) throw new RequestError('Invalid email headers.');
  const subject = (input.subject || 'Your inquiry').replace(/[\r\n]/g, ' ').slice(0, 200);
  const reply = /^re:/i.test(subject) ? subject : `Re: ${subject}`;
  const references = /^<[^<>\s]+>$/.test(input.messageId || '') ? [`In-Reply-To: ${input.messageId}`, `References: ${input.messageId}`] : [];
  const encoded = Buffer.from(body).toString('base64').match(/.{1,76}/g)?.join('\r\n') || '';
  return Buffer.from([`From: ${from}`, `To: ${input.email}`, `Subject: =?UTF-8?B?${Buffer.from(reply).toString('base64')}?=`,
    `Message-ID: <${id}@radmio.app>`, ...references, 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', encoded,
  ].join('\r\n')).toString('base64url');
}
