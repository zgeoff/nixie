import type { AnswerGuest, Guest } from '@heynixie/sandbox';
import { RUNTIME_WAIT_MS } from '../../constants.ts';
import type { createSandbox } from '../create-sandbox.ts';
import { RuntimeClosedError } from '../make-watched-runtime.ts';
import type { SandboxLife } from '../types.ts';
import { waitWithin } from '../wait-within.ts';
import { watchAnswer } from '../watch-answer.ts';
import { watchRuntime } from '../watch-runtime.ts';
import type { NotedSandbox } from './types.ts';

export interface WakeRequest {
  readonly answer: AnswerGuest | null;

  // The sandbox to make for the key, when it needs a new one.
  readonly fresh: Parameters<typeof createSandbox>[1];

  // Takes over a sandbox that woke, or may still wake, and that this open leaves to nobody.
  readonly sleepUnheld: (id: string, waking: Promise<unknown>) => void;
  readonly signal?: AbortSignal;

  // Set for a move of files, which no work on the web asked for, so the sandbox wakes with no network.
  readonly isMove?: true;
}

export async function wakeSandbox(
  life: SandboxLife,
  current: NotedSandbox,
  request: WakeRequest,
): Promise<Guest | null> {
  const kind = request.fresh.kind;
  const answer = watchAnswer(life, { sandboxID: current.id, kind }, request.answer);

  // The kind may have changed since the sandbox was made, and what opens it was checked against today's.
  const network = request.isMove === true ? 'none' : request.fresh.spec.network;
  const waking = life.runtime.open(current.id, { ...current.spec, network }, answer, kind);

  void watchRuntime(life, { sandboxID: current.id, doing: 'wake', kind }, waking);

  try {
    const guest = await waitWithin(waking, {
      clock: life.clock,
      limitMs: RUNTIME_WAIT_MS,
      signal: request.signal,
    });

    if (guest !== null) {
      life.memory.watch({ id: current.id, kind, guest, isNew: false });

      await life.notes.woken(current.id);
    }

    return guest;
  } catch (error) {
    // A runtime may wake the sandbox before the open fails, or after it was given up. One that was
    // never asked left it as it was.
    if (!(error instanceof RuntimeClosedError)) {
      request.sleepUnheld(current.id, waking);
    }

    throw error;
  }
}
