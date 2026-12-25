import { done, field, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';
import { P, match } from 'ts-pattern';
import { z } from 'zod';
import { CHANGES_MODELS } from '../constants.ts';
import { HOUR_MS } from '../copies/constants.ts';
import type { RequestCopies } from '../copies/create-request-copies.ts';
import type { CopiesKept } from '../copies/types.ts';
import { writeAllCopiesDropped } from '../copies/write-all-copies-dropped.ts';
import { modelsSettings } from '../settings/models-settings.ts';
import type { ModelsScope } from '../types.ts';

const keepInput = z
  .strictObject({
    forHours: z
      .union([z.int().min(1), z.literal('always')])
      .nullable()
      .describe('How many hours to keep copies for, which is cut to 24, or always. null stops.'),
    drop: z
      .boolean()
      .exactOptional()
      .describe(
        'Whether to delete every copy there is as nixie stops. Left out, they stay until they are too old or too many.',
      ),
  })
  .refine((input) => input.drop !== true || input.forHours === null, {
    path: ['drop'],
    error: 'delete the copies only as nixie stops, with null for forHours',
  });

const keepOutput = z.strictObject({ isOn: z.boolean(), untilMs: field.time().nullable() });
const keepRefusal = z.strictObject({ kind: z.literal('not-offered') });

type KeepInput = z.infer<typeof keepInput>;

// Turns the copies of requests on or off, and deletes the ones there are when asked to. A time runs on
// through a restart and a pause.
export function buildKeepCopies(
  copies: RequestCopies | null,
): Operation<ModelsScope, KeepInput, z.infer<typeof keepOutput>, z.infer<typeof keepRefusal>> {
  return {
    description: 'Keeps a copy of each request that nixie sends to a model, or stops.',
    input: keepInput,
    output: keepOutput,
    refusal: keepRefusal,
    describeRefusal: () => 'This nixie is not set up to keep copies of requests.',
    impact: () => CHANGES_MODELS,
    describe: (input) => ({ sentence: describeKeep(input), fields: [] }),
    apply: async (tx, input) => {
      if (copies === null) {
        return refuse({ kind: 'not-offered' as const });
      }

      const kept = pickKept(input.forHours, tx.nowMs);

      await modelsSettings.change(tx, { keepCopies: kept });

      if (input.drop === true) {
        await writeAllCopiesDropped(tx);
      }

      return done({ isOn: kept !== 'off', untilMs: isRecord(kept) ? kept.untilMs : null });
    },
  };
}

const MOST_HOURS = 24;

function describeKeep(input: KeepInput): string {
  const forHours = input.forHours;

  if (forHours === null) {
    return input.drop === true
      ? 'Stop keeping copies of model requests, and delete every copy there is'
      : 'Stop keeping copies of model requests';
  }

  return forHours === 'always'
    ? 'Keep a copy of every model request'
    : `Keep a copy of every model request for ${String(Math.min(forHours, MOST_HOURS))} hours`;
}

function pickKept(forHours: KeepInput['forHours'], nowMs: number): Exclude<CopiesKept, null> {
  return match(forHours)
    .returnType<Exclude<CopiesKept, null>>()
    .with(null, () => 'off')
    .with('always', (always) => always)
    .with(P.number, (hours) => ({ untilMs: nowMs + Math.min(hours, MOST_HOURS) * HOUR_MS }))
    .exhaustive();
}
