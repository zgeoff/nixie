import type { AgentModel, ChosenModel, ModelChoice } from '@heynixie/agent';
import type { WiredRead } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import type { AskedFor, ReadModel } from '../types.ts';
import { makeNotePriced } from './make-note-priced.ts';
import type { NotePorts, NotePricedOptions } from './make-note-priced.ts';

export interface AgentModelOptions extends NotePricedOptions {
  // The feature whose threads run on the tasks' model, and whether one of them may run only on a model
  // whose price nixie knows.
  readonly tasks: {
    readonly feature: string;
    readonly needsPrice: (wired: WiredRead, threadID: string) => Promise<boolean>;

    // The name of the task model that a thread's task asked for, or null for the usual one. Left out,
    // each task runs on the usual one.
    readonly readTaskModel?: (wired: WiredRead, threadID: string) => Promise<string | null>;
  };

  // The model that an ask of a role runs on. Any other role runs on the one for small requests.
  readonly askRoles?: Readonly<Record<string, 'conversation' | 'task'>>;

  // How the host of the sandbox that sends each request is. Until it is ready, each turn waits.
  readonly readSandboxHost: () => { readonly isReady: boolean };

  // What ends a wait beside a provider, a choice or a key that changes, such as a rule.
  readonly alsoWakesOn: readonly string[];
}

interface ModelPorts<Profile> extends NotePorts {
  readonly readModel: (
    wired: WiredRead,
    asked: AskedFor & { readonly inTurn?: ModelChoice | undefined },
  ) => Promise<ReadModel<Profile> | null>;
  readonly wakesOn: readonly string[];
  readonly onRequestSent: AgentModel<Profile>['onRequestSent'] | null;
}

const UNPRICED_TEXT =
  "The task has a dollar limit, and nixie doesn't know what its model costs. Choose a model with a known price to let it go on.";

// All that the agent needs of the models that the user chose: the one each thread runs on, the one for
// small requests, and who hears how a request ended.
export function buildAgentModel<Profile>(
  ports: ModelPorts<Profile>,
  options: AgentModelOptions,
): AgentModel<Profile> {
  const askRoles = new Map(Object.entries(options.askRoles ?? {}));

  return {
    readModel: async (wired, asked) => {
      if (!options.readSandboxHost().isReady) {
        return { kind: 'sandbox-host' };
      }

      const isTask = asked.feature === options.tasks.feature;

      const taskModel = isTask
        ? await options.tasks.readTaskModel?.(wired, asked.threadID)
        : undefined;

      const askedFor = isTask
        ? { taskModel: taskModel ?? null }
        : ({ role: 'conversation' } as const);

      const read = await ports.readModel(wired, { ...askedFor, inTurn: asked.inTurn });

      invariant(read !== null, 'only small requests can have no model');

      return match(read)
        .with({ kind: 'waiting' }, (waiting) => ({
          kind: 'model' as const,
          provider: waiting.provider,
          text: waiting.text,
        }))
        .with({ kind: 'ready' }, async (chosen) => {
          if (!isTask || chosen.isPriced) {
            return chosen;
          }

          const needsPrice = await options.tasks.needsPrice(wired, asked.threadID);

          return needsPrice
            ? { kind: 'model' as const, provider: chosen.provider, text: UNPRICED_TEXT }
            : chosen;
        })
        .exhaustive();
    },
    wakesOn: [...ports.wakesOn, ...options.alsoWakesOn],
    onRequestPriced: makeNotePriced(ports, options),
    ...(ports.onRequestSent === null || ports.onRequestSent === undefined
      ? {}
      : { onRequestSent: ports.onRequestSent }),

    // A feature's question never waits for a model.
    asks: {
      readModel: async (wired, _feature, role): Promise<ChosenModel<Profile> | null> => {
        if (!options.readSandboxHost().isReady) {
          return null;
        }

        const read = await ports.readModel(wired, { role: askRoles.get(role) ?? 'small' });

        return read?.kind === 'ready' ? read : null;
      },
    },
  };
}
