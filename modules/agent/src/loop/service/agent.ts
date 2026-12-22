import { createAgentService } from './create-agent-service.ts';
import { createModelThreadsUse } from './create-model-threads-use.ts';

// The distribution turns the agent on with create(), and a feature gets threads that a model runs with
// modelThreads.use().
export const agent = {
  create: createAgentService,
  modelThreads: { use: createModelThreadsUse },
} as const;
