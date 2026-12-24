import type { Site } from '../types.ts';
import { parseHost, parseURLHost } from './parse-host.ts';

// The site that a host, a host with a port, or a URL names, or null. It keeps www, which the covering
// keys need, and formatPlace leaves out.
export function parseSite(text: string): Site | null {
  const trimmed = text.trim();
  const host = trimmed.includes('://') ? parseURLHost(trimmed) : parseHost(trimmed);

  return host === null ? null : { kind: 'site', host, hasSubdomains: false };
}
