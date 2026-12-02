import type { BrowserClient } from '@wringer/browser';
import type { DriveContext } from '@wringer/core';
import { z } from 'zod';
import { runEnrolCode } from './run-enrol-code';

const argsSchema = z.strictObject({
  kind: z.enum(['browser', 'device']).default('browser'),
});

interface EnrolCodeContext extends Pick<DriveContext, 'target' | 'endpoints' | 'exec' | 'secrets'> {
  readonly drivers: { readonly browser: Pick<BrowserClient, 'type'> };
}

// The `enrol-code` command types a fresh code into the enrol form and never returns it, so a journey
// enrols with no code in its shell, its trace or its output.
export const enrolCodeCommand = {
  path: ['enrol-code'],
  summary:
    'Issue a code with `nixie enrol-code`, or `nixie enrol-code device` with --kind device, and type it into the textbox "Enrolment code" of the open page. The code never reaches the output or the evidence',
  effect: 'write',
  args: argsSchema,
  data: z.strictObject({ kind: z.enum(['browser', 'device']) }),
  run: async (args: z.output<typeof argsSchema>, ctx: EnrolCodeContext) => {
    const enrol = await runEnrolCode(ctx, args.kind);

    await ctx.drivers.browser.type({ role: 'textbox', name: 'Enrolment code', value: enrol.code });

    return { kind: args.kind };
  },
} as const;
