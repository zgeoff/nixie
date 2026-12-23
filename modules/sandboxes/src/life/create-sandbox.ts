import type { AnswerGuest, Guest, RuntimeSpec } from '@heynixie/sandbox';
import { RUNTIME_WAIT_MS } from '../constants.ts';
import type { NewSandbox } from '../state/write-notes.ts';
import type { LateCreate, SandboxLife } from './types.ts';
import { waitWithin } from './wait-within.ts';
import { watchAnswer } from './watch-answer.ts';
import { watchRuntime } from './watch-runtime.ts';

export interface CreatedSandbox {
  readonly id: string;
  readonly guest: Guest;
}

export interface CreateRequest {
  readonly signal?: AbortSignal | undefined;

  // Set for a move of files, which no work on the web asked for, so the sandbox starts with no network.
  readonly isMove?: true;

  // Takes over a noted sandbox whose create failed or was given up, which the runtime may still
  // make.
  readonly giveUp: (id: string, late: LateCreate) => void;
}

interface CreateOutcome {
  isPending: boolean;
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

  const spec: RuntimeSpec =
    request.isMove === true ? { ...sandbox.spec, network: 'none' } : sandbox.spec;

  const watched = watchAnswer(life, { sandboxID: id, kind: sandbox.kind }, answer);

  // The caller may give up while the note is written, and then the runtime makes nothing.
  const creating = Promise.try(() => {
    request.signal?.throwIfAborted();

    return life.runtime.create(id, spec, watched, sandbox.kind);
  });

  const outcome: CreateOutcome = { isPending: true };

  // Started before any wait on the create, so a create that settled is never read as pending.
  void markSettled(creating, outcome);
  void watchRuntime(life, { sandboxID: id, doing: 'create', kind: sandbox.kind }, creating);

  try {
    const guest = await waitWithin(creating, {
      clock: life.clock,
      limitMs: RUNTIME_WAIT_MS,
      signal: request.signal,
    });

    life.memory.watch({ id, kind: sandbox.kind, guest, isNew: true });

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

async function markSettled(creating: Promise<Guest>, outcome: CreateOutcome): Promise<void> {
  try {
    await creating;
  } catch {
    // The wait on the create hears of its failure.
  }

  outcome.isPending = false;
}
