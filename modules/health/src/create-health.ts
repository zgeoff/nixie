import { defineFeature, done } from '@heynixie/kernel';
import type { HealthPort } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { DEFAULT_EVERY_MS } from './constants.ts';
import { createWatchedPart } from './create-watched-part.ts';
import { healthReportSchema } from './health-report-schema.ts';
import { pickStatus } from './pick-status.ts';
import type { HealthOptions, HealthReport } from './types.ts';

// Runs each check in the background, and answers from memory how nixie is. A part counts as not ready
// until its first check ends, and once its last answer is older than three of its intervals, so a
// loop that died leaves no part ready.
export function createHealth(options: HealthOptions) {
  const clock = options.clock;
  const parts = options.checks.map((check) => createWatchedPart(check, clock));

  invariant(
    new Set(parts.map((part) => part.part)).size === parts.length,
    'two health checks name one part',
  );

  const readReport = (): HealthReport => {
    const read = parts.map((part) => ({ part: part.part, ...part.read() }));

    return {
      status: pickStatus(
        parts.map((part, index) => ({
          weight: part.weight,
          isReady: read[index]?.isReady === true,
        })),
      ),
      parts: read,
    };
  };

  const kit = defineFeature<object>()({ name: 'health', subjects: {}, migrations: [] });

  const feature = kit.feature({
    about: 'check what works in nixie and which parts need attention.',
    operations: {
      'health.read': kit.operation({
        description:
          'Returns whether nixie works: one status for the whole, and each part with the reason ' +
          'it is not ready or a note.',
        input: z.strictObject({}),
        output: healthReportSchema,
        impact: () => ({
          changesData: false,
          undoable: true,
          destinations: [],
          widensAccess: false,
        }),
        describe: () => ({ sentence: 'Read how nixie is', fields: [] }),
        sources: () => [],
        apply: () => Promise.resolve(done(readReport())),
      }),
    },
    workers: [
      {
        name: 'check',
        everyMs: Math.min(
          DEFAULT_EVERY_MS,
          ...options.checks.map((check) => check.everyMs ?? DEFAULT_EVERY_MS),
        ),

        // A pause must hide nothing that broke.
        runsWhileHeld: true,
        work: async (context) => {
          const due = parts.filter((part) => part.dueAtMs() <= context.atMs);

          await Promise.all(due.map((part) => part.check(context)));

          return { nextAtMs: Math.min(...parts.map((part) => part.dueAtMs())) };
        },
      },
    ],
  });

  const status: HealthPort = { readStatus: () => readReport().status };

  return { feature, status, readReport };
}
