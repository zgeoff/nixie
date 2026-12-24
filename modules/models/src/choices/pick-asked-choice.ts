import type { ModelChoice } from '@heynixie/agent';
import { P, match } from 'ts-pattern';
import type { AskedFor, Choices } from '../types.ts';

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
    .with({ role: 'task' }, { taskModel: null }, () =>
      toChosen(choices.task ?? choices.conversation),
    )
    .with({ taskModel: P.string }, (named) => {
      const taskModel = Object.hasOwn(choices.taskModels, named.taskModel)
        ? choices.taskModels[named.taskModel]
        : undefined;

      return taskModel === undefined
        ? { kind: 'name-gone', name: named.taskModel }
        : { kind: 'chosen', choice: taskModel.choice };
    })
    .exhaustive();
}

function toChosen(choice: ModelChoice | null): AskedChoice {
  return choice === null ? { kind: 'none-chosen' } : { kind: 'chosen', choice };
}
