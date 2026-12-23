import type { ProxyTarget } from './parse-proxy-target.ts';
import type { ProxyHead } from './types.ts';

// Each is about one connection and not the request. The host goes out as the address names it.
const DROPPED = new Set(['connection', 'expect', 'host', 'keep-alive', 'te', 'trailer', 'upgrade']);

// The head as it goes to the site, which closes after one reply.
export function buildForwardHead(head: ProxyHead, target: ProxyTarget): string {
  const kept = head.headers.filter(
    (header) => !DROPPED.has(header.name) && !header.name.startsWith('proxy-'),
  );

  const lines = [
    `${head.method} ${target.path} HTTP/1.1`,
    `Host: ${target.authority}`,
    ...kept.map((header) => header.line),
    'Connection: close',
  ];

  return `${lines.join('\r\n')}\r\n\r\n`;
}
