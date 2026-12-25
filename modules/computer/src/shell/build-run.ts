import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { buildActOperation } from '../act/build-act-operation.ts';
import { runDeskAsk } from '../act/run-desk-ask.ts';
import type { ActPlan } from '../page/build-page-operation.ts';
import { tellNewDisk } from '../session/tell-new-disk.ts';
import { writeOpened } from '../state/write-opened.ts';
import { DISK_NOTE } from './shell-input.ts';

const MAX_SECONDS = 300;
const DEFAULT_SECONDS = 60;
const MAX_OUTPUT_BYTES = 64 * 1024;

// The guest ends a command at its own limit. The attempt waits this much longer for its answer.
const ANSWER_GRACE_MS = 30_000;
const RUN_LIMIT_MS = MAX_SECONDS * 1000 + ANSWER_GRACE_MS;

const DESCRIPTION =
  "Runs a bash command on your computer, in the folder of its files, and returns its exit code and output, each output cut at 64 KiB. Use it for work whose files must still be there later. For a short program whose files you don't need again, use code_run. When files changed after you asked for it, it is refused, so look at them and ask again.";

export function buildRun(plan: ActPlan) {
  return buildActOperation({
    description: `${DESCRIPTION}${DISK_NOTE}`,
    input: z.strictObject({
      command: z
        .string()
        .min(1)
        .describe('The bash command, which gets no input, such as "ls -la notes".'),
      timeoutSeconds: z
        .int()
        .min(1)
        .max(MAX_SECONDS)
        .optional()
        .describe('How long it may run, from 1 to 300 seconds. 60 when left out.'),
    }),
    output: z.object({
      // null for a command that its time limit or a signal ended
      exitCode: z.int().nullable(),
      hasTimedOut: z.boolean(),
      stdout: field.outsideText(),
      stderr: field.outsideText(),
      isStdoutCut: z.literal(true).optional(),
      isStderrCut: z.literal(true).optional(),
      seconds: z.number(),
      isNewDisk: z.literal(true).optional(),
    }),
    effects: ['computer.run'],
    pins: { command: 'first-words', timeoutSeconds: 'any' },
    opens: 'own',
    whileHeld: 'waits',
    timeLimitMs: RUN_LIMIT_MS,
    checksFiles: true,
    changesFiles: true,
    reach: () => Promise.resolve({ hosts: [], changesData: true, effects: ['computer.run'] }),
    describe: (asked) => ({
      sentence: 'Run a command on the computer, which may contact any site',
      fields: [
        {
          label: 'Command',
          value: asked.command,
          edit: { path: ['command'], kind: 'text' as const },
        },
        { label: 'May run', value: `${String(asked.timeoutSeconds ?? DEFAULT_SECONDS)} seconds` },
      ],
      approveLabel: 'Run command',
    }),
    attempt: async (context, asked) => {
      const timeLimitMs = (asked.timeoutSeconds ?? DEFAULT_SECONDS) * 1000;

      const ran = await runDeskAsk(plan.desktop, context, {
        ask: {
          kind: 'run',
          command: asked.command,
          timeLimitMs,
          maxOutputBytes: MAX_OUTPUT_BYTES,
        },
        opens: 'own',
        answers: 'ran',
        timeLimitMs: timeLimitMs + ANSWER_GRACE_MS,
      });

      return ran.kind === 'refused' ? ran : { kind: 'acted', value: ran };
    },
    write: async (tx, written) => {
      const reply = written.value.reply;

      await writeOpened(tx, { ...written.by, isNewDisk: written.value.isNewDisk });

      return {
        exitCode: reply.exitCode,
        hasTimedOut: reply.hasTimedOut,
        stdout: reply.stdout.text,
        stderr: reply.stderr.text,
        ...(reply.stdout.isCut ? { isStdoutCut: true as const } : {}),
        ...(reply.stderr.isCut ? { isStderrCut: true as const } : {}),
        seconds: reply.seconds,
        ...tellNewDisk(tx, plan.desktop.run),
      };
    },
  });
}
