import type { SandboxRuntime } from '@heynixie/sandbox';
import { readErrorStatus } from '@impz/client';
import { isRecord } from '@zgeoff/std';
import { startImpRuntime } from './start-imp-runtime.ts';
import type { ImpRuntimeOptions } from './start-imp-runtime.ts';

export type OpenedImpRuntime =
  | { readonly kind: 'open'; readonly runtime: SandboxRuntime }
  | { readonly kind: 'down'; readonly reason: string };

// The runtime on impd, or why impd can't serve yet, such as while its host restarts. It rejects for
// what only a changed setting fixes, such as a token that impd refuses.
export async function openImpRuntime(options: ImpRuntimeOptions): Promise<OpenedImpRuntime> {
  try {
    const runtime = await startImpRuntime(options);

    return { kind: 'open', runtime };
  } catch (error) {
    const reason = findDownReason(error);

    if (reason === null) {
      throw error;
    }

    return { kind: 'down', reason };
  }
}

// Why impd can't serve yet, or null when it answered and refused.
function findDownReason(error: unknown): string | null {
  if (!(error instanceof Error)) {
    return null;
  }

  if (isDown(error)) {
    return error.name === 'TimeoutError' ? 'impd did not answer in time' : error.message;
  }

  // The adapter names the image in an error of its own, with impd's as the cause.
  return findDownReason(error.cause) === null ? null : error.message;
}

// A failed connection carries its system call's code, such as ECONNREFUSED or EAI_AGAIN. A code such
// as ERR_TLS_CERT_ALTNAME_INVALID names a wrong setting.
const CONNECTION_CODE = /^E(?!RR_)[A-Z_]+$/u;
const REQUEST_TIMEOUT = 408;
const TOO_MANY_REQUESTS = 429;

function isDown(error: Error): boolean {
  const status = readErrorStatus(error);

  if (status !== undefined) {
    return status >= 500 || status === REQUEST_TIMEOUT || status === TOO_MANY_REQUESTS;
  }

  const code = isRecord(error) ? error['code'] : undefined;

  return error.name === 'TimeoutError' || (typeof code === 'string' && CONNECTION_CODE.test(code));
}
