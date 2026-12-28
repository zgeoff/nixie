import type { createConversation } from '@heynixie/conversation';
import type { ProviderProfile } from '@heynixie/model-provider';
import type { createModels } from '@heynixie/models';
import { toExactOptional } from '@zgeoff/std';

type ThreadModels = Pick<
  ReturnType<typeof createModels<ProviderProfile>>,
  'readModel' | 'listTaskModels'
>;

type ModelCheck = NonNullable<Parameters<typeof createConversation>[0]['checkModel']>;

// Whether a thread may run on a model: one that the user chose, for the conversation, tasks, small
// requests or by name, and that can take a request now. A thread never widens where the user's words
// go or what they cost.
export function makeModelCheck(models: ThreadModels): ModelCheck {
  return async (wired, asked) => {
    const named = await models.listTaskModels(wired);

    const chosen = await Promise.all(
      [
        { role: 'conversation' as const },
        { role: 'task' as const },
        { role: 'small' as const },
        ...named.map((model) => ({ taskModel: model.name })),
      ].map((askedFor) => models.readModel(wired, askedFor)),
    );

    const isChosen = chosen.some(
      (read) =>
        read?.kind === 'ready' &&
        read.provider === asked.provider &&
        read.model === asked.model &&
        read.choice.upstream === asked.upstream,
    );

    if (!isChosen) {
      return false;
    }

    // An effort that the model doesn't take would otherwise give way to its usual one.
    const read = await models.readModel(wired, {
      role: 'conversation',
      inTurn: toExactOptional({ ...asked, effort: asked.effort ?? '' }),
    });

    return (
      read?.kind === 'ready' && (asked.effort === undefined || read.choice.effort === asked.effort)
    );
  };
}
