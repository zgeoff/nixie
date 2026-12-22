import { existsSync } from 'node:fs';
import { ORPCError } from '@orpc/client';
import { buildHostClient } from './build-host-client.ts';
import { HOST_ANSWER_TIMEOUT_MS } from './constants.ts';

type HostClient = ReturnType<typeof buildHostClient>;

export interface LongHostCall<Answer> {
  readonly socketPath: string;
  readonly send: typeof fetch;

  // How long a nixie that answered its ping gets to finish the work.
  readonly deadlineMs: number;
  readonly call: (client: HostClient, signal: AbortSignal) => Promise<Answer>;
}

export type LongHostAnswer<Answer> =
  | { readonly kind: 'answered'; readonly answer: Answer }
  | { readonly kind: 'not-running'; readonly detail: string }
  | { readonly kind: 'failed'; readonly detail: string }

  // It took the work on, then stopped answering, as it does when it stops.
  | { readonly kind: 'cut-off'; readonly detail: string }

  // It took the work on, and still runs it past the deadline.
  | { readonly kind: 'unfinished' };

// Asks the running host for work that takes long: a ping with a short deadline, then the work with
// the long one the caller gives. A missing socket means no nixie answers, and an error the host sends
// back means it answered and failed.
export async function runLongHostCall<Answer>(
  request: LongHostCall<Answer>,
): Promise<LongHostAnswer<Answer>> {
  if (!existsSync(request.socketPath)) {
    return { kind: 'not-running', detail: 'no socket' };
  }

  const client = buildHostClient(request.socketPath, request.send);

  try {
    await client.ping({}, { signal: AbortSignal.timeout(HOST_ANSWER_TIMEOUT_MS) });
  } catch (error) {
    return error instanceof ORPCError
      ? { kind: 'failed', detail: error.message }
      : { kind: 'not-running', detail: String(error) };
  }

  const deadline = AbortSignal.timeout(request.deadlineMs);

  try {
    return { kind: 'answered', answer: await request.call(client, deadline) };
  } catch (error) {
    if (deadline.aborted) {
      return { kind: 'unfinished' };
    }

    return error instanceof ORPCError
      ? { kind: 'failed', detail: error.message }
      : { kind: 'cut-off', detail: String(error) };
  }
}
