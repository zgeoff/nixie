import { HostSilentError } from '@heynixie/sandbox';
import type { OpenSandbox, PersistentSandboxes } from '@heynixie/sandboxes';
import type { Heard, Next, Script, ScriptProcess } from '@heynixie/script-replay';
import type { Step } from '@heynixie/threads';
import { ENGINE_KEY } from '../constants.ts';
import type { ScriptsScope } from '../types.ts';

export interface EngineParts {
  readonly process: ScriptProcess;
  readonly sandboxes: PersistentSandboxes;

  // The sandboxes that were given up, because nothing in them answered.
  readonly given: Set<string>;
}

// unopened: no sandbox opens now, which says nothing about the script.
type Replayed = Next | { readonly kind: 'unopened'; readonly why: string };

export interface StepEngine {
  readonly replay: (script: Script, heard: readonly Heard[]) => Promise<Replayed>;
  readonly close: () => Promise<void>;
}

// Replays one step's script in the sandbox that all scripts share, which it opens at the first replay.
// A replay that breaks or runs out of time runs once more. One whose sandbox another step gave up runs
// again and counts nothing.
export function createStepEngine(parts: EngineParts, step: Step<ScriptsScope>): StepEngine {
  const held: { sandbox: OpenSandbox | null } = { sandbox: null };

  const close = async (): Promise<void> => {
    const sandbox = held.sandbox;

    held.sandbox = null;

    await sandbox?.close();
  };

  const open = async (): Promise<OpenSandbox> => {
    const sandbox = await (held.sandbox === null
      ? parts.sandboxes.open(ENGINE_KEY, { step })
      : Promise.resolve(held.sandbox));

    held.sandbox = sandbox;

    await parts.process.start(sandbox);

    return sandbox;
  };

  const giveUp = async (sandboxID: string): Promise<boolean> => {
    const isFirst = !parts.given.has(sandboxID);

    if (isFirst) {
      parts.given.add(sandboxID);

      await step.commit((tx) => parts.sandboxes.remove(tx.wired, ENGINE_KEY));
    }

    await close();

    return isFirst;
  };

  return {
    close,
    replay: async (script, heard) => {
      let misses = 0;

      while (true) {
        let sandbox: OpenSandbox;

        try {
          sandbox = await open();
        } catch (error) {
          if (step.stopped.aborted) {
            throw error;
          }

          await close();

          return { kind: 'unopened', why: formatUnopened(error) };
        }

        const next = await parts.process.replay(script, heard, step.stopped);

        const isMissed = next.kind === 'broke' || (next.kind === 'limit' && next.limit === 'time');

        if (!isMissed) {
          return next;
        }

        const isCounted =
          next.kind === 'broke' && next.isSilent === true ? await giveUp(sandbox.sandboxID) : true;

        misses += isCounted ? 1 : 0;

        if (misses === 2) {
          return next;
        }
      }
    },
  };
}

function formatUnopened(error: unknown): string {
  return error instanceof HostSilentError
    ? 'the place where scripts run does not answer, and nixie tries again'
    : 'the place where scripts run does not open, and nixie tries again';
}
