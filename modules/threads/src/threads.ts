import { createMessageType } from './messages/create-message-type.ts';
import { createMessagesUse } from './messages/create-messages-use.ts';
import { createRunnerUse } from './runners/create-runner-use.ts';
import { createThreadsService } from './service/create-threads-service.ts';
import { createTriggerOffer } from './triggers/create-trigger-offer.ts';

// The distribution calls create(). A feature declares message types, reaches threads, runs its own,
// and offers what happens in it with triggers.offer().
export const threads = {
  create: createThreadsService,
  messages: { use: createMessagesUse, type: createMessageType },
  runners: { use: createRunnerUse },
  triggers: { offer: createTriggerOffer },
} as const;
