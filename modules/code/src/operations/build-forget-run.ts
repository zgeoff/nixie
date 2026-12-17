import { operation } from '@heynixie/core';
import type { Operation } from '@heynixie/core';
import { RUN_SUBJECT_TYPE } from '../constants.ts';
import { parseForgetRunInput } from '../inputs/parse-forget-run-input.ts';
import type { ForgetRunInput, ForgetRunOutput } from '../types.ts';

// Erases a run's output, its files and every send of them, with the conversation's references.
export function buildForgetRun(): Operation<ForgetRunInput, ForgetRunOutput> {
  return operation<ForgetRunInput, ForgetRunOutput>({
    parse: parseForgetRunInput,
    run(tx, input) {
      const row = tx.get('SELECT run_id FROM code_runs WHERE run_id = ?', input.run);

      if (row === undefined) {
        return { kind: 'not-found' };
      }

      tx.erase({ subject: { type: RUN_SUBJECT_TYPE, id: input.run } });

      return { kind: 'forgotten' };
    },
  });
}
