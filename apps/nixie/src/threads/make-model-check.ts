import type { createConversation } from '@heynixie/conversation';
import type { ProviderProfile } from '@heynixie/model-provider';
import type { createModels } from '@heynixie/models';
import { toExactOptional } from '@zgeoff/std';

type ThreadModels = Pick<
  ReturnType<typeof createModels<ProviderProfile>>,
  'readModel' | 'listTaskModels'
>;

export type ModelCheck = NonNullable<Parameters<typeof createConversation>[0]['checkModel']>;

// Whether a thread may run on a model: one that a connected provider offers, at an effort it takes.
// An upstream says who else gets the user's words, so only the one they chose for that model may be
// named, and it can't be left out.
export function makeModelCheck(models: ThreadModels): ModelCheck {
  return async (wired, asked) => {
    const read = await models.readModel(wired, {
      role: 'conversation',
      inTurn: toExactOptional({ ...asked, effort: asked.effort ?? '' }),
    });

    // An effort that the model doesn't take would otherwise give way to its usual one.
    const isOffered =
      read?.kind === 'ready' && (asked.effort === undefined || read.choice.effort === asked.effort);

    if (!isOffered) {
      return false;
    }

    const named = await models.listTaskModels(wired);

    const chosen = await Promise.all(
      [
        { role: 'conversation' as const },
        { role: 'task' as const },
        { role: 'small' as const },
        ...named.map((model) => ({ taskModel: model.name })),
      ].map((askedFor) => models.readModel(wired, askedFor)),
    );

    const upstreams = chosen.flatMap((one) =>
      one?.kind === 'ready' && one.provider === asked.provider && one.model === asked.model
        ? [one.choice.upstream]
        : [],
    );

    return upstreams.length === 0
      ? asked.upstream === undefined
      : upstreams.includes(asked.upstream);
  };
}
