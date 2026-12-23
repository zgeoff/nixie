import { toBareHost } from '../address/to-bare-host.ts';

export interface ProxyTarget {
  readonly host: string;
  readonly port: number;

  // The host as the Host header has it, and the path. Both are empty for a tunnel.
  readonly authority: string;
  readonly path: string;

  // What the scan reads. A tunnel's names the host that is looked up, as reading it can change how it
  // is written. A plain request's is as the guest wrote it, because its head is scanned as sent.
  readonly url: string;
}

// Where a request or a tunnel goes, or null when it names no place this proxy goes to.
export function parseProxyTarget(method: string, target: string): ProxyTarget | null {
  return method === 'CONNECT' ? parseTunnel(target) : parsePlain(target);
}

const TUNNEL = /^(?:\[[\da-f:.]+\]|[^:[\]/?#@\\]+):\d+$/iu;

function parseTunnel(target: string): ProxyTarget | null {
  const url = TUNNEL.test(target) ? URL.parse(`https://${target}/`) : null;

  if (url === null || url.port === '0') {
    return null;
  }

  return {
    host: toBareHost(url.hostname),
    port: url.port === '' ? 443 : Number(url.port),
    authority: '',
    path: '',
    url: `https://${url.host}/`,
  };
}

function parsePlain(target: string): ProxyTarget | null {
  const url = URL.parse(target);

  if (url?.protocol !== 'http:' || url.port === '0') {
    return null;
  }

  return {
    host: toBareHost(url.hostname),
    port: url.port === '' ? 80 : Number(url.port),
    authority: url.host,
    path: `${url.pathname}${url.search}`,
    url: target,
  };
}
