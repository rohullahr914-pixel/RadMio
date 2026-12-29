import { createHash, createHmac } from 'node:crypto';
import { z } from 'zod';
import { RequestError } from './beta-access';
import type { Proposal, Provider } from './connectors-contract';
import { operatorUrl, sendRequest, type Transport } from './connectors-transport';

const calendarScope = 'https://www.googleapis.com/auth/calendar.events.owned';
const calendarPath = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
const mcpVersion = '2025-06-18';
const secret = z.string().min(8).max(4096).regex(/^[\x21-\x7e]+$/);
const phoneId = z.string().regex(/^[0-9]{5,25}$/);

export const connection = z.discriminatedUnion('provider', [
  z.strictObject({ provider: z.literal('whatsapp'), phoneId, token: secret }),
  z.strictObject({ provider: z.literal('api'), token: secret }),
  z.strictObject({ provider: z.literal('webhook'), token: secret.min(32) }),
  z.strictObject({ provider: z.literal('mcp'), token: secret }),
]);

// oxlint-disable-next-line no-control-regex -- Reject untrusted control and bidi characters.
const body = z.string().trim().min(1).max(4000).regex(/^[^\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]+$/);
export const proposal = z.discriminatedUnion('provider', [
  z.strictObject({ provider: z.literal('calendar'), text: body.max(250).regex(/^[^\r\n]+$/),
    start: z.iso.datetime(), minutes: z.number().int().min(5).max(240), to: z.email().max(254).optional() }),
  z.strictObject({ provider: z.literal('whatsapp'), text: body, to: z.string().regex(/^\+[1-9]\d{6,14}$/) }),
  z.strictObject({ provider: z.literal('api'), text: body }),
  z.strictObject({ provider: z.literal('webhook'), text: body }),
  z.strictObject({ provider: z.literal('mcp'), text: body }),
]);

export type Credential = z.infer<typeof connection> | { provider:'calendar'; token:string };
export type Destination = { url:string; label:string; tool?:string };

export function calendarRedirect() {
  const value = process.env.GOOGLE_CALENDAR_REDIRECT_URI;
  if (!value || !process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) return;
  try {
    const url = new URL(value);
    const local = ['127.0.0.1', 'localhost'].includes(url.hostname) && url.protocol === 'http:';
    if ((!local && url.protocol !== 'https:') || url.username || url.password || url.search || url.hash ||
        url.pathname !== '/api/connectors/calendar/callback') return;
    return url.href;
  } catch { return; }
}

export function destination(provider: Provider): Destination | undefined {
  if (provider === 'calendar') return calendarRedirect() ? { url:calendarPath, label:'Primary calendar' } : undefined;
  if (provider === 'whatsapp') {
    const version = process.env.WHATSAPP_GRAPH_VERSION;
    if (version && /^v\d{1,3}\.\d{1,2}$/.test(version)) return { url:'https://graph.facebook.com/' + version, label:'Meta Graph ' + version };
    return;
  }
  const url = operatorUrl({ api:process.env.RADMIO_API_URL, webhook:process.env.RADMIO_WEBHOOK_URL, mcp:process.env.RADMIO_MCP_URL }[provider]);
  if (!url) return;
  const label = new URL(url).hostname;
  if (provider !== 'mcp') return { url, label };
  const tool = process.env.RADMIO_MCP_TOOL;
  if (tool && /^[a-zA-Z0-9_.-]{1,64}$/.test(tool)) return { url, label:label + ' · ' + tool, tool };
}

export function calendarAuthorize(state:string, verifier:string) {
  const redirect = calendarRedirect();
  if (!redirect) throw new RequestError('Configure Calendar OAuth on the server.', 503);
  return 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
    client_id:process.env.GOOGLE_CLIENT_ID!, redirect_uri:redirect, response_type:'code', access_type:'offline',
    prompt:'consent', scope:calendarScope, state, code_challenge_method:'S256',
    code_challenge:createHash('sha256').update(verifier).digest('base64url'),
  });
}

const bearer = (token:string) => ({ Authorization:'Bearer ' + token });
const json = { 'Content-Type':'application/json' };
const unavailable = () => new RequestError('The provider could not verify this connection or action.', 502);

async function googleTokens(params:Record<string,string>, send:Transport) {
  const response = await send('https://oauth2.googleapis.com/token', {
    method:'POST', headers:{'Content-Type':'application/x-www-form-urlencoded'},
    body:new URLSearchParams({client_id:process.env.GOOGLE_CLIENT_ID!, client_secret:process.env.GOOGLE_CLIENT_SECRET!, ...params}).toString(),
  });
  return z.object({access_token:secret,refresh_token:secret.optional(),scope:z.string().optional()}).parse(await response.json());
}

export async function exchangeCalendar(code:string, verifier:string, send:Transport=sendRequest) {
  const redirect = calendarRedirect();
  if (!redirect) throw unavailable();
  const token = await googleTokens({grant_type:'authorization_code',code,code_verifier:verifier,redirect_uri:redirect},send);
  if (!token.refresh_token || !token.scope?.split(' ').includes(calendarScope)) throw unavailable();
  const response = await send(calendarPath + '?maxResults=1&fields=summary,accessRole', {
    method:'GET', headers:bearer(token.access_token),
  });
  const result = z.object({summary:z.string().trim().min(1).max(200),accessRole:z.literal('owner')}).parse(await response.json());
  return {credential:{provider:'calendar', token:token.refresh_token} as const, label:'Primary · ' + result.summary, verified:true};
}

// One pinned tool, one text argument. Neither remote descriptions nor results are forwarded to the model.
async function mcp(target:Destination, token:string, send:Transport, text?:string) {
  const headers:Record<string,string> = {...bearer(token),...json,Accept:'application/json, text/event-stream'};
  async function rpc(method:string, params:object, id?:number) {
    const result = await send(target.url,{method:'POST',headers:{...headers},body:JSON.stringify({jsonrpc:'2.0',method,params,id})});
    if (!id) {
      if (result.status !== 202) throw unavailable();
      return;
    }
    if (id === 1) {
      const session = result.headers.get('mcp-session-id');
      if (session) headers['MCP-Session-Id'] = z.string().regex(/^[\x21-\x7e]{1,512}$/).parse(session);
    }
    const type = result.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    const content = await result.text();
    const messages:unknown[] = type === 'application/json' ? [JSON.parse(content)] :
      type === 'text/event-stream' ? content.split(/\r?\n\r?\n/).flatMap(block => {
        const data = block.split(/\r?\n/).filter(line=>line.startsWith('data:')).map(line=>line.slice(5)).join('\n');
        return data.trim() ? [JSON.parse(data)] : [];
      }) : [];
    const envelope = z.object({jsonrpc:z.literal('2.0'), id:z.literal(id), error:z.never().optional(), result:z.unknown()});
    const match = messages.map(message=>envelope.safeParse(message)).find(entry=>entry.success);
    if (!match?.success) throw unavailable();
    return match.data.result;
  }
  try {
    const init = await rpc('initialize',{protocolVersion:mcpVersion,capabilities:{},clientInfo:{name:'radmio',version:'0.3'}},1);
    z.object({protocolVersion:z.literal(mcpVersion),capabilities:z.object({tools:z.object({})})}).parse(init);
    headers['MCP-Protocol-Version'] = mcpVersion;
    await rpc('notifications/initialized',{});
    const list = z.object({tools:z.array(z.object({name:z.string(),inputSchema:z.unknown()}))}).parse(await rpc('tools/list',{},2));
    const match = list.tools.filter(tool=>tool.name===target.tool);
    if (match.length !== 1) throw unavailable();
    z.object({
      type:z.literal('object'), properties:z.object({text:z.object({type:z.literal('string')})}),
      required:z.array(z.literal('text')).optional(),
    }).parse(match[0].inputSchema);
    if (text !== undefined) {
      const call = await rpc('tools/call',{ name:target.tool, arguments:{text} },3);
      z.object({isError:z.literal(false).optional(), content:z.array(z.unknown())}).parse(call);
    }
  } finally {
    if (headers['MCP-Session-Id']) {
      await send(target.url, {method:'DELETE',headers}).catch(()=>undefined);
    }
  }
}

export async function checkCredential(credential:z.infer<typeof connection>, target:Destination, send:Transport=sendRequest) {
  let label = target.label;
  if (credential.provider === 'whatsapp') {
    const result = await send(target.url + '/' + credential.phoneId + '?fields=id,display_phone_number', {
      method:'GET', headers:bearer(credential.token),
    });
    const profile = z.object({id:z.literal(credential.phoneId),display_phone_number:z.string().regex(/^[+\d ()-]{5,32}$/)}).parse(await result.json());
    label = profile.display_phone_number;
  }
  if (credential.provider === 'mcp') await mcp(target,credential.token,send);
  return {credential,label,verified:credential.provider === 'whatsapp' || credential.provider === 'mcp'};
}

export async function executeAction(credential:Credential, target:Destination, input:Proposal, actionId:string, send:Transport=sendRequest) {
  const draft = proposal.parse(input);
  if (credential.provider !== draft.provider) throw unavailable();
  if (draft.provider === 'calendar') {
    if (Date.parse(draft.start) <= Date.now()) throw new RequestError('Choose a future appointment.');
    const {access_token} = await googleTokens({refresh_token:credential.token,grant_type:'refresh_token'},send);
    const end = new Date(Date.parse(draft.start) + draft.minutes * 60000).toISOString();
    const query = new URLSearchParams({timeMin:draft.start,timeMax:end,singleEvents:'true',fields:'items(transparency),nextPageToken'});
    const events = await send(calendarPath + '?' + query, { method:'GET', headers:bearer(access_token) });
    const busy = z.object({items:z.array(z.object({transparency:z.string().optional()})),nextPageToken:z.string().optional()}).parse(await events.json());
    if (busy.nextPageToken || busy.items.some(event=>event.transparency !== 'transparent')) {
      throw new RequestError('Calendar conflict. Choose another time.',409);
    }
    const id = createHash('sha256').update(actionId).digest('hex');
    const response = await send(calendarPath + (draft.to ? '?sendUpdates=all' : ''), {
      method:'POST', headers:{...json,...bearer(access_token)},
      body:JSON.stringify({id,summary:draft.text,start:{dateTime:draft.start},end:{dateTime:end},
        attendees:draft.to ? [{email:draft.to}] : undefined}),
    });
    z.object({id:z.literal(id),status:z.literal('confirmed')}).parse(await response.json());
    return 'event created';
  }
  if (draft.provider === 'whatsapp' && credential.provider === 'whatsapp') {
    const response = await send(target.url + '/' + phoneId.parse(credential.phoneId) + '/messages', {
      method:'POST',headers:{...json,...bearer(credential.token)},
      body:JSON.stringify({messaging_product:'whatsapp',recipient_type:'individual',to:draft.to.slice(1),type:'text',text:{body:draft.text,preview_url:false}}),
    });
    z.object({messages:z.array(z.object({id:z.string().startsWith('wamid.')})).min(1)}).parse(await response.json());
    return 'accepted by Meta';
  }
  if (draft.provider === 'mcp') {
    await mcp(target,credential.token,send,draft.text);
    return 'tool responded';
  }
  const headers:Record<string,string> = {...json,'Idempotency-Key':actionId};
  const body = JSON.stringify(draft.provider === 'webhook' ? {id:actionId,type:'radmio.approved',text:draft.text} : {text:draft.text});
  if (draft.provider === 'webhook') {
    const timestamp = String(Math.floor(Date.now()/1000));
    headers['X-Radmio-Timestamp'] = timestamp;
    headers['X-Radmio-Signature'] = 'sha256=' + createHmac('sha256',credential.token).update(timestamp + '.' + body).digest('hex');
  } else Object.assign(headers,bearer(credential.token));
  const result = await send(target.url,{method:'POST',headers,body});
  if (!result.ok) throw unavailable();
  return 'HTTP ' + result.status;
}
