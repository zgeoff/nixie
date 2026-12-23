import { MAX_SCANNED_BYTES } from './constants.ts';
import type { ProxyHeader, ProxyRefusal } from './types.ts';

// How long the body is, or why the proxy can't scan it.
export function pickBodyLength(
  headers: readonly ProxyHeader[],
  limitBytes = MAX_SCANNED_BYTES,
): number | ProxyRefusal {
  if (headers.some((header) => header.name === 'transfer-encoding')) {
    return {
      status: '411 Length Required',
      reason: 'a chunked body cannot be scanned for a secret',
    };
  }

  const lengths = headers.filter((header) => header.name === 'content-length');
  const [length] = lengths;

  if (length === undefined) {
    return 0;
  }

  if (lengths.length > 1 || !/^\d{1,15}$/u.test(length.value)) {
    return { status: '400 Bad Request', reason: 'the content length is invalid' };
  }

  const bytes = Number(length.value);

  return bytes > limitBytes
    ? {
        status: '413 Payload Too Large',
        reason: 'a body this large cannot be scanned for a secret',
      }
    : bytes;
}
