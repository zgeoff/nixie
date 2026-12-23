import { toBareHost } from '../address/to-bare-host.ts';

export interface ProxyTarget {
  readonly host: string;
  readonly port: number;

  // The host and its port as nixie goes to them, and the path, which is empty for a tunnel.
  readonly authority: string;
  readonly path: string;

  // The address as the guest wrote it. Parsing lowercases a host, which can hide a secret in it, so
  // the scan reads this beside what goes out.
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

  const port = url.port === '' ? 443 : Number(url.port);

  return {
    host: toBareHost(url.hostname),
    port,
    authority: `${url.hostname}:${String(port)}`,
    path: '',
    url: `https://${target.replace(/:443$/u, '')}/`,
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
