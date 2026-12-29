import { request } from 'node:https';
import { isIP } from 'node:net';
import { lookup } from 'node:dns/promises';
import ipaddr from 'ipaddr.js';
import { RequestError } from './beta-access';

export type RemoteRequest = { method: 'POST' | 'GET' | 'DELETE'; headers: Record<string, string>; body?: string };
export type Transport = (url: string, request: RemoteRequest) => Promise<Response>;

export function operatorUrl(value?: string) {
  if (!value || value.length > 2048 || /[\s\\?#]/.test(value)) return;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.port || url.username || url.password || isIP(url.hostname) ||
      !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(url.hostname) ||
      /\.(?:localhost|internal|local|home|lan|invalid|onion)$/.test(url.hostname)) return;
    return url.href;
  } catch { return; }
}

// Use a single validated address for this socket while preserving the hostname for TLS.
// IPv6-only integrations are deliberately unsupported until IPv6 egress policy is configured.
export function publicAddress(ip: string) {
  return isIP(ip) === 4 && ipaddr.parse(ip).range() === 'unicast';
}

export const sendRequest: Transport = async (url, { method, headers, body }) => {
  const target = new URL(url);
  if (target.protocol !== 'https:' || target.port || target.username || target.password) throw new RequestError('Invalid service address.');
  const error = new RequestError('Service request could not be confirmed.', 502);
  const signal = AbortSignal.timeout(8000);
  const entries = await Promise.race([
    lookup(target.hostname, { family: 4, all: true }),
    new Promise<never>((_,reject) => signal.addEventListener('abort', () => reject(error), {once:true})),
  ]);
  if (!entries.length || !entries.every(item=>publicAddress(item.address))) throw error;
  return new Promise<Response>((resolve, reject) => {
    const req = request({
      hostname:entries[0].address, path:target.pathname + target.search, servername:target.hostname,
      method, headers:{...headers, Host:target.hostname}, signal, family: 4, agent: false, rejectUnauthorized: true,
    }, res => {
      const status = res.statusCode || 0;
      if (status < 200 || status > 299) {
        res.destroy();
        reject(error);
        return;
      }
      let size = 0;
      const parts: Buffer[] = [];
      res.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > 262144) res.destroy(error);
        else parts.push(chunk);
      });
      res.on('error', () => reject(error));
      res.on('end', () => {
        if (!res.complete) return reject(error);
        try {
          const selected = new Headers();
          for (const name of ['mcp-session-id', 'content-type','x-restli-id']) {
            const value = res.headers[name];
            if (typeof value === 'string') selected.set(name, value);
          }
          resolve(new Response(size ? Buffer.concat(parts) : null, { status, headers: selected }));
        } catch { reject(error); }
      });
    });
    req.on('error', () => reject(error));
    req.end(body);
  });
};
