import { lookup } from 'node:dns/promises';
import { get } from 'node:https';
import { isIP } from 'node:net';
import ipaddr from 'ipaddr.js';
import { Parser } from 'htmlparser2';
import { RequestError } from './beta-access';

const maxBytes = 1_048_576;

export function siteHosts() {
  return (process.env.KNOWLEDGE_HOSTS || '').toLowerCase().split(',').map(s => s.trim()).filter(Boolean);
}

export function siteUrl(input: string, hosts = siteHosts()) {
  const invalid = () => new RequestError('Use the direct HTTPS page URL on a permitted host, without credentials, query or fragment.');
  let url: URL;
  try { url = new URL(input); } catch { throw invalid(); }
  if (url.protocol !== 'https:' || url.port || url.username || url.password || /[?#\\]/.test(input)
      || !hosts.includes(url.hostname) || !url.hostname.includes('.') || isIP(url.hostname)
      || url.hostname.startsWith('[') || url.hostname.endsWith('.') || url.hostname.endsWith('.local')) {
    throw invalid();
  }
  return url;
}

export function publicAddress(address: string) {
  if (!isIP(address)) return false;
  const ip = ipaddr.parse(address);
  // Restrict IPv6 to global unicast and exclude all special-purpose ranges.
  return ip.range() === 'unicast' && (ip.kind() === 'ipv4' || (ip.toByteArray()[0] & 0xe0) === 0x20);
}

export function visibleText(html: string) {
  const omit = new Set(['script', 'style', 'head', 'template', 'noscript', 'iframe', 'svg', 'canvas', 'nav', 'footer', 'form']);
  const parts: string[] = [];
  let depth = 0, hidden = 0;
  const parser = new Parser({
    onopentag(name, attrs) {
      if (++depth > 150) throw new RequestError('Page markup is too deeply nested.');
      if (hidden || omit.has(name) || 'hidden' in attrs || attrs['aria-hidden'] === 'true') hidden++;
      else parts.push(' ');
    },
    onclosetag() {
      depth--;
      if (hidden) hidden--;
      else parts.push(' ');
    },
    ontext(value) { if (!hidden) parts.push(value); },
  });
  parser.end(html);
  return parts.join('').replace(/\s+/gu, ' ').trim();
}

export async function fetchSite(input: string) {
  const url = siteUrl(input);
  const unavailable = () => new RequestError('Could not load this public page. Verify the URL, host and HTTPS configuration.', 502);
  const signal = AbortSignal.timeout(10_000);
  try {
    const addresses = await Promise.race([
      lookup(url.hostname, { all: true }),
      new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(unavailable()), { once: true })),
    ]);
    if (!addresses.length || !addresses.every(item => publicAddress(item.address))) throw unavailable();
    const pinned = addresses.find(item => item.family === 4) ?? addresses[0];
    const text = await new Promise<string>((resolve, reject) => {
      // No second DNS lookup, cookies, auth headers, proxy agent or redirect following.
      const request = get({
        hostname: pinned.address, family: pinned.family, path: url.pathname,
        servername: url.hostname, agent: false, signal, rejectUnauthorized: true,
        headers: { Host: url.hostname, Accept: 'text/html,text/plain', 'Accept-Encoding': 'identity' },
      }, response => {
        const type = response.headers['content-type']?.split(';')[0].toLowerCase().trim();
        if (response.statusCode !== 200 || !['text/plain', 'text/html'].includes(type || '')
            || (response.headers['content-encoding'] || 'identity') !== 'identity') {
          reject(new RequestError('Use a direct link to a UTF-8 HTML or plain text page. Redirects are disabled.'));
          response.destroy();
          return;
        }
        let size = 0;
        const chunks: Buffer[] = [];
        response.on('error', reject);
        response.on('data', (chunk: Buffer) => {
          if ((size += chunk.length) > maxBytes) {
            reject(new RequestError('Page exceeds 1 MB.'));
            response.destroy();
          } else chunks.push(chunk);
        });
        response.on('end', () => {
          try {
            const content = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
            resolve(type === 'text/html' ? visibleText(content) : content);
          } catch { reject(new RequestError('The page could not be parsed as UTF-8.')); }
        });
      });
      request.on('error', reject);
    });
    return { title: (url.host + url.pathname).slice(0, 150), text, url: url.href };
  } catch (error) {
    throw error instanceof RequestError ? error : unavailable();
  }
}
