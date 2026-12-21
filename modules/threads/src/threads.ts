import { createMessageType } from './messages/create-message-type.ts';
import { createMessagesUse } from './messages/create-messages-use.ts';
import { createRunnerUse } from './runners/create-runner-use.ts';
import { createThreadsService } from './service/create-threads-service.ts';

// The distribution turns the service on with threads.create(). A feature declares its kinds of
// message with threads.messages.type(), reaches threads with threads.messages.use(), and runs its
// own with threads.runners.use().
export const threads = {
  create: createThreadsService,
  messages: { use: createMessagesUse, type: createMessageType },
  runners: { use: createRunnerUse },
} as const;
