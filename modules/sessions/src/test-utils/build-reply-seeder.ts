import type { TasksContext } from '@heynixie/tasks/task';
import type { KeptReplyInput } from './seed-kept-reply';
import { seedKeptReply } from './seed-kept-reply';

export interface ReplySeederDeps {
  readonly context: Pick<TasksContext, 'log' | 'definitions'>;
}

export function buildReplySeeder(deps: ReplySeederDeps) {
  return {
    keptReply: (input: KeptReplyInput) => seedKeptReply(deps.context, input),
  };
}
