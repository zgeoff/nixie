import type { AnswerGuest, Guest } from '@heynixie/sandbox';
import { RUNTIME_WAIT_MS } from '../constants.ts';
import type { NewSandbox } from '../state/write-notes.ts';
import { removeSandbox } from './remove-sandbox.ts';
import type { SandboxLife } from './types.ts';
import { waitWithin } from './wait-within.ts';

export interface CreatedSandbox {
  readonly id: string;
  readonly guest: Guest;
}

// Notes the sandbox, then has the runtime make it. One that arrives after its caller gave up is
// destroyed when it does.
export async function createSandbox(
  life: SandboxLife,
  sandbox: NewSandbox,
  answer: AnswerGuest | null,
  signal?: AbortSignal,
): Promise<CreatedSandbox> {
  const id = await life.notes.began(sandbox);

  life.live.add(id);

  const creating = life.runtime.create(id, sandbox.spec, answer);

  try {
    const guest = await waitWithin(creating, {
      clock: life.clock,
      limitMs: RUNTIME_WAIT_MS,
      signal,
    });

    return { id, guest };
  } catch (error) {
    void removeLate(life, id, creating);
    throw error;
  }
}

// A create that failed may still have left a sandbox behind.
async function removeLate(life: SandboxLife, id: string, creating: Promise<Guest>): Promise<void> {
  await Promise.allSettled([creating]);

  await removeSandbox(life, id);
}
