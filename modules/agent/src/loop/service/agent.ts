import { createSurfaceUse } from '../../surfaces/create-surface-use.ts';
import { createAgent } from './create-agent.ts';
import { createAsksUse } from './create-asks-use.ts';
import { createModelThreadsUse } from './create-model-threads-use.ts';

// The distribution turns the agent on with create(), and a feature gets threads that a model runs with
// modelThreads.use(), asks a model small questions with asks.use(), or brings a surface of its own with
// surfaces.use().
export const agent = {
  create: createAgent,
  modelThreads: { use: createModelThreadsUse },
  asks: { use: createAsksUse },
  surfaces: { use: createSurfaceUse },
} as const;
