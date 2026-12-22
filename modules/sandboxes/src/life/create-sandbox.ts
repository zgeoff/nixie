import type { AnswerGuest, Guest } from '@heynixie/sandbox';
import { RUNTIME_WAIT_MS } from '../constants.ts';
import type { NewSandbox } from '../state/write-notes.ts';
import { markSettled } from './mark-settled.ts';
import type { PendingWork } from './mark-settled.ts';
import type { LateCreate, SandboxLife } from './types.ts';
import { waitWithin } from './wait-within.ts';

export interface CreatedSandbox {
  readonly id: string;
  readonly guest: Guest;
}

export interface CreateRequest {
  readonly signal?: AbortSignal | undefined;

  // Takes over a noted sandbox whose create failed or was given up, which the runtime may still
  // make.
  readonly giveUp: (id: string, late: LateCreate) => void;
}

// Notes the sandbox, then has the runtime make it.
export async function createSandbox(
  life: SandboxLife,
  sandbox: NewSandbox,
  answer: AnswerGuest | null,
  request: CreateRequest,
): Promise<CreatedSandbox> {
  const id = await life.notes.began(sandbox);

  const limitEndsAtMs = life.clock.now() + RUNTIME_WAIT_MS;
  const creating = life.runtime.create(id, sandbox.spec, answer);
  const outcome: PendingWork = { isPending: true };

  void markSettled(creating, outcome);

  try {
    const guest = await waitWithin(creating, {
      clock: life.clock,
      limitMs: RUNTIME_WAIT_MS,
      signal: request.signal,
    });

    return { id, guest };
  } catch (error) {
    request.giveUp(id, {
      creating,
      limitEndsAtMs,
      readIsPending: () => outcome.isPending,
    });

    throw error;
  }
}
