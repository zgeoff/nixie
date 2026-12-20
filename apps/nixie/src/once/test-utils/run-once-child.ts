// The heavy test runs this as nixie's process. It runs the steps it is given, printing one JSON line
// per result, prepare, hold point and late notice, then the kernel's rows. A hold step, or a dig
// held at its hold point, waits until the test kills the process.
import { systemClock } from '@zgeoff/std';
import { z } from 'zod';
import { runOnceSteps } from './run-once-steps.ts';

const stepSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('act'),
    operation: z.string(),
    input: z.unknown(),
    once: z.string().optional(),
  }),
  z.object({
    kind: z.literal('answer'),
    questionID: z.string(),
    choice: z.string(),
    once: z.string().optional(),
    background: z.boolean().optional(),
  }),
  z.object({ kind: z.literal('settle') }),
  z.object({ kind: z.literal('rows') }),
  z.object({ kind: z.literal('hold') }),
]);

const retrySchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('never') }),
  z.object({ kind: z.literal('repeatable') }),
  z.object({ kind: z.literal('with-key'), windowMs: z.int() }),
]);

const [
  dataPath = '',
  serviceURL = '',
  atText = '0',
  retryText = '{}',
  stepsText = '[]',
  holdAtText = '',
] = process.argv.slice(2);

const retryJSON: unknown = JSON.parse(retryText);
const stepsJSON: unknown = JSON.parse(stepsText);

await runOnceSteps({
  dataPath,
  serviceURL,
  atMs: Number(atText),
  retry: retrySchema.parse(retryJSON),
  holdAt: holdAtText === '' ? null : z.enum(['check', 'prepare']).parse(holdAtText),
  steps: z.array(stepSchema).parse(stepsJSON),
  printLine: (line) => {
    console.log(JSON.stringify(line));
  },
  clock: systemClock,
  fetch,
});
