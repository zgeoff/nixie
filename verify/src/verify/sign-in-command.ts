import { z } from 'zod';
import { runSignIn } from './run-sign-in.ts';

const argsSchema = z.strictObject({
  device: z.string().min(1).default('hallway tablet'),
  reset: z.boolean().default(false),
});

// It drives no feature of its own, so it never counts as a drive for `done`.
export const signInCommand = {
  path: ['sign-in'],
  summary:
    'Sign the browser in through the enrol form with a code from `nixie enrol-code`, as the device --device (hallway tablet by default). A preview signs the browser in by itself, so there it only opens nixie and checks that. A signed-in browser keeps its session, unless --reset first clears the browser to no cookies, storage or tabs',
  effect: 'write',
  countsAsDrive: false,
  timeoutMs: 60_000,
  args: argsSchema,
  data: z.strictObject({ enrolled: z.boolean(), device: z.string().nullable() }),
  run: (args: z.output<typeof argsSchema>, ctx: Parameters<typeof runSignIn>[0]) =>
    runSignIn(ctx, args),
} as const;
