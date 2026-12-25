import { SendRefusedError } from '@heynixie/kernel';
import type { WorkerContext } from '@heynixie/kernel';
import { runServiceCall } from '../call/run-service-call.ts';
import { ServiceSilentError } from '../call/service-silent-error.ts';
import type { CodingParts, CodingScope, SessionRow } from '../types.ts';
import type { LiveState } from './types.ts';

type Context = WorkerContext<CodingScope>;

// How each session is now, under its ID. One that the service won't tell of is left out.
export async function readStates(
  context: Context,
  parts: CodingParts,
  sessions: readonly SessionRow[],
): Promise<ReadonlyMap<string, LiveState>> {
  const states = new Map<string, LiveState>();

  for (const session of sessions) {
    const state = await readState(context, parts, session);

    if (state !== null) {
      states.set(session.session_id, state);
    }
  }

  return states;
}

// Null when the service won't say how the session is now, which leaves the state it had.
async function readState(
  context: Context,
  parts: CodingParts,
  session: SessionRow,
): Promise<LiveState | null> {
  const atMs = context.atMs;

  try {
    const read = await runServiceCall(context, parts, (called) =>
      called.service.read(called.line, session.external_id ?? '', { prompt: false, turns: 0 }),
    );

    return read.kind === 'missing'
      ? { state: 'ended', question: null, lastReply: null, atMs }
      : {
          state: read.value.state,
          question: read.value.question,
          lastReply: read.value.lastReply,
          atMs,
        };
  } catch (error) {
    // One machine that doesn't answer holds up no other session.
    if (error instanceof ServiceSilentError) {
      return null;
    }

    // Only a refused key asks for a wait, and it stops the round.
    if (error instanceof SendRefusedError && error.retryAfterMs === null) {
      return null;
    }

    throw error;
  }
}
