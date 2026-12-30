import type { ModelChoice } from '@heynixie/agent';
import { P, match } from 'ts-pattern';
import type { AskedFor, Choices, NamedModel } from '../types.ts';

export type AskedChoice =
  | { readonly kind: 'chosen'; readonly choice: ModelChoice }

  // Small requests are off.
  | { readonly kind: 'off' }
  | { readonly kind: 'none-chosen' }
  | { readonly kind: 'name-gone'; readonly name: string };

export function pickAskedChoice(choices: Choices, asked: AskedFor): AskedChoice {
  return match(asked)
    .returnType<AskedChoice>()
    .with({ role: 'small' }, () =>
      choices.small === null ? { kind: 'off' } : { kind: 'chosen', choice: choices.small },
    )
    .with({ role: 'conversation' }, () => toChosen(choices.conversation))
    .with({ agentModel: P.string }, (named) => {
      const choice = findNamed(choices.agentModels, named.agentModel);

      return choice === null
        ? { kind: 'name-gone', name: named.agentModel }
        : { kind: 'chosen', choice };
    })
    .exhaustive();
}

function toChosen(choice: ModelChoice | null): AskedChoice {
  return choice === null ? { kind: 'none-chosen' } : { kind: 'chosen', choice };
}

function findNamed(models: Readonly<Record<string, NamedModel>>, name: string): ModelChoice | null {
  return Object.hasOwn(models, name) ? (models[name]?.choice ?? null) : null;
}
