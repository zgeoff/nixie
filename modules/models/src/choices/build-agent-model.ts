import type { AgentModel, ChosenModel, ModelChoice } from '@heynixie/agent';
import type { WiredRead } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import type { AskedFor, ReadModel } from '../types.ts';
import { makeNotePriced } from './make-note-priced.ts';
import type { NotePorts, NotePricedOptions } from './make-note-priced.ts';

export interface AgentModelOptions extends NotePricedOptions {
  readonly readAgentModels?: (
    wired: WiredRead,
    inboxID: string,
  ) => Promise<{ readonly override: string | null; readonly preference: string | null } | null>;

  readonly askRoles?: readonly {
    readonly feature: string;
    readonly role: string;
    readonly choice: 'conversation' | 'small';
    readonly purpose: string;
  }[];

  // How the host of the sandbox that sends each request is. Until it is ready, each turn waits.
  readonly readSandboxHost: () => { readonly isReady: boolean };

  // What ends a wait beside a provider, a choice or a key that changes, such as a rule.
  readonly alsoWakesOn: readonly string[];
}

interface ModelPorts<Profile> extends NotePorts {
  readonly readModel: (
    wired: WiredRead,
    asked: AskedFor & { readonly purpose?: string; readonly inTurn?: ModelChoice | undefined },
  ) => Promise<ReadModel<Profile> | null>;
  readonly wakesOn: readonly string[];
  readonly onRequestSent: AgentModel<Profile>['onRequestSent'] | null;
}

// All that the agent needs of the models that the user chose: the one each thread runs on, the one for
// small requests, and who hears how a request ended.
export function buildAgentModel<Profile>(
  ports: ModelPorts<Profile>,
  options: AgentModelOptions,
): AgentModel<Profile> {
  const askRoles = options.askRoles ?? [];

  return {
    pinsTurns: true,
    readModel: async (wired, asked) => {
      if (!options.readSandboxHost().isReady) {
        return { kind: 'sandbox-host' };
      }

      const choice = await readConversationChoice(wired, options, asked.threadID);
      const read = await ports.readModel(wired, { ...choice, inTurn: asked.inTurn });

      invariant(read !== null, 'only small requests can have no model');

      return match(read)
        .with({ kind: 'waiting' }, (waiting) => ({
          kind: 'model' as const,
          provider: waiting.provider,
          text: waiting.text,
          ...(waiting.requiresNewTurn === true ? { requiresNewTurn: true as const } : {}),
        }))
        .with({ kind: 'ready' }, (chosen) => chosen)
        .exhaustive();
    },
    wakesOn: [...ports.wakesOn, ...options.alsoWakesOn],
    onRequestPriced: makeNotePriced(ports, options),
    ...(ports.onRequestSent === null || ports.onRequestSent === undefined
      ? {}
      : { onRequestSent: ports.onRequestSent }),

    // A feature's question never waits for a model.
    asks: {
      readModel: async (wired, feature, role): Promise<ChosenModel<Profile> | null> => {
        if (!options.readSandboxHost().isReady) {
          return null;
        }

        const use = askRoles.find(
          (candidate) => candidate.feature === feature && candidate.role === role,
        );

        if (use === undefined) {
          return null;
        }

        const read = await ports.readModel(wired, { role: use.choice, purpose: use.purpose });

        return read?.kind === 'ready' ? read : null;
      },
    },
  };
}

async function readConversationChoice(
  wired: WiredRead,
  options: AgentModelOptions,
  inboxID: string,
): Promise<AskedFor> {
  const models = await options.readAgentModels?.(wired, inboxID);

  const name = models?.override ?? models?.preference ?? null;

  return name === null ? { role: 'conversation' } : { agentModel: name };
}
