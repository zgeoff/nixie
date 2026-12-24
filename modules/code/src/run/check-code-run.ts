import type { FileAskerTx } from '@heynixie/files';
import type { ActionOrigin } from '@heynixie/kernel';
import { CODE_RUN_MESSAGES } from '../constants.ts';
import type { CodeRunInput } from '../inputs/code-run-input.ts';
import type { CodeRunPlan } from './prepare-code-run.ts';
import { readOwnedInputs } from './read-owned-inputs.ts';
import { readRunInputs } from './read-run-inputs.ts';

// Says why the call can't work as things stand, or null when it can, so nobody is shown a card for
// one that can't. It keeps nothing of what it read, because a card can wait for days.
export async function checkCodeRun(
  plan: Pick<CodeRunPlan, 'runs' | 'files' | 'ports'>,
  input: CodeRunInput,
  tx: FileAskerTx & { readonly action: ActionOrigin },
): Promise<string | null> {
  if (plan.runs === null) {
    return CODE_RUN_MESSAGES.noImage;
  }

  const read = await readRunInputs(plan.files, tx, input, () =>
    readOwnedInputs(plan.ports, tx.wired, tx.action, input),
  );

  return read.kind === 'refused' ? read.message : null;
}
