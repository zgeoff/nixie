import type { InstalledOperation, KernelWriteTx } from '../kernel-parts.ts';
import type { ActionID } from '../types.ts';
import { ACTION_DESCRIBED } from './constants.ts';
import { drawDescription } from './draw-description.ts';
import type { ActDeps } from './types.ts';

export interface DescribedAction {
  readonly actionID: ActionID;
  readonly installed: InstalledOperation;
  readonly value: unknown;
}

// Drawn before the action runs, while the things it names are still there to read. An operation with
// secret input keeps no words, because they could quote the secret.
export async function writeDescribed(
  deps: ActDeps,
  ktx: KernelWriteTx,
  action: DescribedAction,
): Promise<void> {
  const operation = action.installed.operation;

  if ((operation.secret?.input?.length ?? 0) > 0) {
    return;
  }

  const drawn = await drawDescription(deps, ktx.tx, action.installed, action.value);

  if (drawn.description.kind === 'failed') {
    return;
  }

  const shown = drawn.description.value;

  const sources = new Map(drawn.reads.map((read) => [`${read.type}/${read.id}`, read]));

  await ktx.append({
    kind: ACTION_DESCRIBED,
    subject: { type: 'kernel.action', id: action.actionID },
    references: [...sources.values()].map((target) => ({ role: 'copies', target })),
    clear: operation.isPrivate === undefined ? {} : { isPrivate: true },
    payload: {
      sentence: shown.sentence,
      fields: shown.fields.flatMap((field) =>
        'value' in field ? [{ label: field.label, value: field.value }] : [],
      ),
    },
  });
}
