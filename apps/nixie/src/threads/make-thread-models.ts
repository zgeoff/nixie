import type { AgentModel } from '@heynixie/agent';
import type { createConversation } from '@heynixie/conversation';
import { toExactOptional } from '@zgeoff/std';
import { CONVERSATION_FEATURE } from '../start/constants.ts';
import type { ModelCheck } from './make-model-check.ts';

type ReadInbox = ReturnType<typeof createConversation>['readInbox'];

// Runs each new turn of a thread on the model set for it, while a thread may still run on that model.
// Otherwise, and in a thread with none set, the usual model runs it. A turn under way keeps the one it
// began with.
export function makeThreadModels(readInbox: ReadInbox, checkModel: ModelCheck) {
  return <Profile>(model: AgentModel<Profile>): AgentModel<Profile> => ({
    ...model,
    readModel: async (wired, asked) => {
      const isNewTurn = asked.feature === CONVERSATION_FEATURE && asked.inTurn === undefined;
      const inbox = isNewTurn ? await readInbox(wired, asked.threadID) : null;
      const set = inbox?.model ?? null;

      if (set === null || !(await checkModel(wired, set))) {
        return model.readModel(wired, asked);
      }

      // An effort left out names none that the model takes, so its usual one stands in.
      const inTurn = toExactOptional({ ...set, effort: set.effort ?? '' });

      return model.readModel(wired, { ...asked, inTurn });
    },
  });
}
