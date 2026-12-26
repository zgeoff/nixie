import { HostSilentError } from '@heynixie/sandbox';
import type { SandboxRuntime } from '@heynixie/sandbox';
import { readErrorStatus } from '@impz/client';
import { isConnectionFailure } from '../port/is-connection-failure.ts';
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

  if (!isDown(error)) {
    return null;
  }

  return error.name === 'TimeoutError' ? 'impd did not answer in time' : error.message;
}

const REQUEST_TIMEOUT = 408;
const TOO_MANY_REQUESTS = 429;

function isDown(error: Error): boolean {
  const status = readErrorStatus(error);

  if (status !== undefined) {
    return status >= 500 || status === REQUEST_TIMEOUT || status === TOO_MANY_REQUESTS;
  }

  return (
    error instanceof HostSilentError || error.name === 'TimeoutError' || isConnectionFailure(error)
  );
}
