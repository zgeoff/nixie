import { z } from 'zod';
import { runEnrolForm } from './run-enrol-form.ts';

const argsSchema = z.strictObject({
  device: z.string().min(1).default('hallway tablet'),
});

export const enrolCodeCommand = {
  path: ['enrol-code'],
  summary:
    'Enrol on the open enrol form: issue a code with `nixie enrol-code`, type it and the device name --device (hallway tablet by default), press Enrol, and wait for the page after the form. The code never reaches the output, the evidence or a later snapshot',
  effect: 'write',

  // a preview signs in each browser that opens a page, so it never shows the form
  targets: ['local'],
  timeoutMs: 60_000,
  args: argsSchema,
  data: z.strictObject({ device: z.string() }),
  run: (args: z.output<typeof argsSchema>, ctx: Parameters<typeof runEnrolForm>[0]) =>
    runEnrolForm(ctx, args),
} as const;
