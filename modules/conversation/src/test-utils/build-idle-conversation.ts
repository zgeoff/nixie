import { agent } from '@heynixie/agent';
import { threads } from '@heynixie/threads';
import { CONVERSATION_THREAD_ID } from '../constants.ts';
import { conversation } from '../conversation.ts';

interface ConversationActors {
  readonly owner: string;
  readonly assistant: string;
}

const DEFAULT_ACTORS: ConversationActors = { owner: 'owner', assistant: 'assistant' };

// The conversation with the two services it runs on and no model, for a test of what reaches it.
export function buildIdleConversation(actors: ConversationActors = DEFAULT_ACTORS) {
  return {
    talk: conversation({ system: () => Promise.resolve('You are a helpful assistant.') }),
    services: [
      threads({
        actorID: actors.assistant,
        userID: actors.owner,
        operationsFor: () => ['conversation.read'],
        exchange: { limit: 20, tells: CONVERSATION_THREAD_ID },
      }),
      agent({
        harness: () => {
          throw new Error('this test runs no model');
        },
        readModel: () => Promise.resolve(null),
        surface: () => ({
          tools: () => {
            throw new Error('this test runs no model');
          },
          wordMessage: () => Promise.reject(new Error('this test runs no model')),
        }),
        context: () => Promise.resolve([]),
        zone: 'UTC',
        ownerName: 'Robin',
      }),
    ] as const,
  };
}
