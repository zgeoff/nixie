import { z } from 'zod';
import { controlRoutes } from './harness/control-routes';
import { readLiveOpens } from './read-live-opens';

export const liveOpensCommand = {
  path: ['live', 'opens'],
  summary: 'Count the live streams the browser opened since `up`',
  effect: 'read',
  args: z.strictObject({}),
  data: controlRoutes.liveOpens.output,
  run: (_args: Record<string, never>, ctx: Parameters<typeof readLiveOpens>[0]) =>
    readLiveOpens(ctx),
} as const;
