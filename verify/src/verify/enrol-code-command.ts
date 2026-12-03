import { z } from 'zod';
import { runEnrolForm } from './run-enrol-form';

const argsSchema = z.strictObject({
  kind: z.enum(['browser', 'device']).default('browser'),
  device: z.string().min(1).default('hallway tablet'),
});

export const enrolCodeCommand = {
  path: ['enrol-code'],
  summary:
    'Enrol on the open enrol form: issue a code with `nixie enrol-code`, or `nixie enrol-code device` with --kind device, type it and the device name --device (hallway tablet by default), press Enrol, and wait for the page after the form. The code never reaches the output, the evidence or a later snapshot',
  effect: 'write',
  timeoutMs: 60_000,
  args: argsSchema,
  data: z.strictObject({ kind: z.enum(['browser', 'device']), device: z.string() }),
  run: (args: z.output<typeof argsSchema>, ctx: Parameters<typeof runEnrolForm>[0]) =>
    runEnrolForm(ctx, args),
} as const;
