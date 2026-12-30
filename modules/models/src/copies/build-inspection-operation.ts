import { done, refuse } from '@heynixie/kernel';
import type { ActionOrigin, Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { READS_MODELS } from '../constants.ts';
import type { ModelsScope } from '../types.ts';
import { COPY_SUBJECT_TYPE, READ_COPY_OPERATION } from './constants.ts';
import { readInspection } from './read-inspection.ts';
import { readPreparedInspection } from './read-prepared-inspection.ts';
import type { RequestInspection } from './request-inspection-schema.ts';
import type { InspectionLookup, PreparedInspection } from './types.ts';

interface Refusal {
  readonly kind: 'unavailable';
}

interface Presentation<Input, Output> {
  readonly description: string;
  readonly toolName: string;
  readonly input: z.ZodType<Input>;
  readonly output: z.ZodType<Output>;
  readonly secret?: Operation<ModelsScope, Input, Output>['secret'];
  readonly toOutput: (report: RequestInspection, input: Input, asker: ActionOrigin) => Output;
}

export function buildInspectionOperation<Input, Output>(
  operation: InspectionLookup<Input>,
  presentation: Presentation<Input, Output>,
): Operation<ModelsScope, Input, Output, Refusal, PreparedInspection | null> {
  return {
    description: presentation.description,
    toolName: presentation.toolName,
    input: presentation.input,
    output: presentation.output,
    refusal: z.strictObject({ kind: z.literal('unavailable') }),
    describeRefusal: () => 'You cannot open the input for this model request.',
    ...(presentation.secret === undefined ? {} : { secret: presentation.secret }),
    effects: [READ_COPY_OPERATION],
    impact: async (input, tx) => {
      const selected = await operation.resolve(tx, input);

      return selected === null
        ? READS_MODELS
        : {
            ...READS_MODELS,
            uses: [{ type: COPY_SUBJECT_TYPE, id: selected.requestID }],
          };
    },
    describe: () => ({ sentence: 'Inspect what a model was sent', fields: [] }),
    prepare: (input, context) => readPreparedInspection(operation, input, context),
    apply: async (tx, input, prepared) => {
      const report =
        prepared === null ? null : await readInspection(operation, tx, input, prepared);

      return report === null
        ? refuse({ kind: 'unavailable' as const })
        : done(presentation.toOutput(report, input, tx.action));
    },
  };
}
