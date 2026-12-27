import { SendRefusedError } from '@heynixie/kernel';
import type { Clock } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { DRAW_TIMES } from '../constants.ts';
import type { DrawReply } from '../types.ts';

interface EndedReply {
  readonly kind: 'refused' | 'failed';
  readonly message: string;
  readonly isBilled: boolean;
  readonly reportedDollars?: number;
}

// A picture, or an answer that nothing tries again: a refusal, or a failure that may cost money.
export type FinalReply = Extract<DrawReply, { kind: 'image' }> | EndedReply;

// Draws, and tries again after a rate limit or a failure that cost nothing: up to 3 tries, with no wait
// that would end more than 15 seconds after the first began. It throws a refusal when the last one still
// cost nothing. Any other throw goes through, because the request may have left.
export async function runDrawTries(
  draw: () => Promise<DrawReply>,
  clock: Clock,
  signal: AbortSignal,
): Promise<FinalReply> {
  const startedAtMs = clock.now();

  for (let failures = 1; ; failures += 1) {
    const reply = await readReply(draw);

    if (reply.kind !== 'free-failure') {
      return reply;
    }

    const usualMs = DRAW_TIMES.retryWaitsMs[failures - 1];
    const waitMs = usualMs === undefined ? null : (reply.retryAfterMs ?? usualMs);

    if (waitMs === null || clock.now() + waitMs - startedAtMs > DRAW_TIMES.retryWithinMs) {
      throw new SendRefusedError(reply.message, { changed: 'nothing' });
    }

    await clock.sleep(waitMs, signal);

    // nixie stops, and every try so far cost nothing
    if (signal.aborted) {
      throw new SendRefusedError(reply.message, { changed: 'nothing' });
    }
  }
}

interface FreeFailure {
  readonly kind: 'free-failure';
  readonly message: string;
  readonly retryAfterMs: number | null;
}

async function readReply(draw: () => Promise<DrawReply>): Promise<FinalReply | FreeFailure> {
  try {
    const answered = await draw();

    return match(answered)
      .returnType<FinalReply | FreeFailure>()
      .with({ kind: 'rate-limited' }, (limited) => ({
        kind: 'free-failure',
        message: limited.message,
        retryAfterMs: limited.retryAfterMs,
      }))
      .with({ kind: 'failed', isBilled: false }, (failed) => ({
        kind: 'free-failure',
        message: failed.message,
        retryAfterMs: null,
      }))
      .with({ kind: 'image' }, { kind: 'refused' }, { kind: 'failed' }, (ended) => ended)
      .exhaustive();
  } catch (error) {
    // The network says this only when no connection opened, so the provider heard nothing.
    if (error instanceof SendRefusedError && error.canClear) {
      return {
        kind: 'free-failure',
        message: error.message,
        retryAfterMs: error.retryAfterMs,
      };
    }

    // The kernel takes a refusal of the network's own, after a try that left, for a draw that may have
    // cost money. Every try before this one cost nothing, so the refusal is thrown as the draw's own.
    if (error instanceof SendRefusedError && error.changed === 'nothing') {
      throw new SendRefusedError(error.message, { changed: 'nothing' });
    }

    throw error;
  }
}
