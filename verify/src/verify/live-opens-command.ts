import { z } from 'zod';
import { controlRoutes } from './harness/control-routes';
import { readLiveOpens } from './read-live-opens';

const argsSchema = z.strictObject({
  opened: z.int().nonnegative().optional(),
  minOpened: z.int().nonnegative().optional(),
});

// The `live opens` command counts the live streams the browser opened since `up`; --opened checks
// the count, and --min-opened checks that it is at least that many.
export const liveOpensCommand = {
  path: ['live', 'opens'],
  summary:
    'Count the live streams the browser opened since `up`; --opened checks the count, and --min-opened checks that it is at least that many',
  effect: 'read',
  args: argsSchema,
  data: controlRoutes.liveOpens.output,
  run: (args: z.output<typeof argsSchema>, ctx: Parameters<typeof readLiveOpens>[0]) =>
    readLiveOpens(ctx, args),
} as const;
