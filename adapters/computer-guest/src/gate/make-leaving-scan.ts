import { z } from 'zod';
import type { ScanLeaving } from './types.ts';

const answerSchema = z.object({ rule: z.string().nullable() });
const SCAN_LIMIT_MS = 30_000;

// Asks the proxy that Chromium's requests leave by. Only a 200 with a null rule lets a request go.
export function makeLeavingScan(port: number): ScanLeaving {
  return async (request) => {
    try {
      const response = await fetch(`http://127.0.0.1:${String(port)}/scan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
        redirect: 'error',

        // the proxy serves one call on each connection
        keepalive: false,
        signal: AbortSignal.timeout(SCAN_LIMIT_MS),
      });

      if (response.status !== 200) {
        return `the scan answered ${String(response.status)}`;
      }

      const answer: unknown = await response.json();

      return answerSchema.parse(answer).rule;
    } catch {
      return 'the scan did not answer';
    }
  };
}
