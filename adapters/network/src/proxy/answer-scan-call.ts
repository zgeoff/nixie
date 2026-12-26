import { isRecord } from '@zgeoff/std';
import type { ScanRequest } from './types.ts';

interface ScanAnswer {
  readonly status: string;

  // As JSON.
  readonly body: string;
}

// Answers the browser's driver, which asks before it lets a request be encrypted. Only an answer of
// 200 with a null rule lets the request go.
export function answerScanCall(scan: ScanRequest, bytes: Uint8Array): ScanAnswer {
  const asked = parseAsked(bytes);

  if (asked === null) {
    return { status: '400 Bad Request', body: '{"error":"url, headers and body must be text"}' };
  }

  try {
    const found = scan({ ...asked, isPage: true });

    return { status: '200 OK', body: JSON.stringify({ rule: found?.rule ?? null }) };
  } catch {
    return { status: '500 Internal Server Error', body: '{"error":"the scan failed"}' };
  }
}

interface AskedScan {
  readonly url: string;
  readonly headers: string;
  readonly body: string;
}

function parseAsked(bytes: Uint8Array): AskedScan | null {
  const parsed = parseJSON(new TextDecoder().decode(bytes));

  if (!isRecord(parsed)) {
    return null;
  }

  const url = parsed['url'];
  const headers = parsed['headers'];
  const body = parsed['body'];

  return typeof url === 'string' && typeof headers === 'string' && typeof body === 'string'
    ? { url, headers, body }
    : null;
}

function parseJSON(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
