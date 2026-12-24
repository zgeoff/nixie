import { createAgentService } from './create-agent-service.ts';
import { createAsksUse } from './create-asks-use.ts';
import { createModelThreadsUse } from './create-model-threads-use.ts';

// The distribution turns the agent on with create(), and a feature gets threads that a model runs with
// modelThreads.use(), or asks a model small questions with asks.use().
export const agent = {
  create: createAgentService,
  modelThreads: { use: createModelThreadsUse },
  asks: { use: createAsksUse },
} as const;
