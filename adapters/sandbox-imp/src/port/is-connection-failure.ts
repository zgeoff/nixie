import { readErrorStatus } from '@impz/client';
import { isRecord } from '@zgeoff/std';

// A failed connection carries its system call's code, such as ECONNREFUSED or EAI_AGAIN. A code such
// as ERR_TLS_CERT_ALTNAME_INVALID names a wrong setting.
const CONNECTION_CODE = /^E(?!RR_)[A-Z_]+$/u;

// The code Bun's own fetch and WebSocket give a refused connection.
const BUN_REFUSED_CODES: ReadonlySet<string> = new Set(['ConnectionRefused', 'ConnectionClosed']);

export function isConnectionFailure(error: Error): boolean {
  // impd answered, and a refusal's own code can start with E too.
  if (readErrorStatus(error) !== undefined) {
    return false;
  }

  const code = isRecord(error) ? error['code'] : undefined;

  return typeof code === 'string' && (CONNECTION_CODE.test(code) || BUN_REFUSED_CODES.has(code));
}
