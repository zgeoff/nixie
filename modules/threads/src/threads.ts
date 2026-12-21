import { createMessageType } from './messages/create-message-type.ts';
import { createMessagesUse } from './messages/create-messages-use.ts';
import { createRunnerUse } from './runners/create-runner-use.ts';
import { createThreadsService } from './service/create-threads-service.ts';
import { createTriggerOffer } from './triggers/create-trigger-offer.ts';
import { createWaitUse } from './triggers/create-wait-use.ts';

// The distribution calls create(). A feature declares message types, reaches threads, runs its own,
// offers what happens in it with triggers.offer(), and waits for what happens anywhere with
// triggers.use().
export const threads = {
  create: createThreadsService,
  messages: { use: createMessagesUse, type: createMessageType },
  runners: { use: createRunnerUse },
  triggers: { offer: createTriggerOffer, use: createWaitUse },
} as const;
