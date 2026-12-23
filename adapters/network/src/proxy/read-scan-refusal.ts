import type { ProxyRefusal, ScanRequest, ScannedRequest } from './types.ts';

// Why the scan keeps the request in, or null when it may go. A scan that fails keeps it in too.
export function readScanRefusal(scan: ScanRequest, request: ScannedRequest): ProxyRefusal | null {
  try {
    return scan(request) === null
      ? null
      : { status: '403 Forbidden', reason: 'the request holds a secret' };
  } catch {
    return { status: '403 Forbidden', reason: 'the request could not be scanned for a secret' };
  }
}
