import type { SubjectRef } from '../core-tier/types.ts';
import type { InstalledOperation, KernelWriteTx } from '../kernel-parts.ts';
import type { ActionID, Question } from '../types.ts';
import { ACTION_DESCRIBED } from './constants.ts';

export interface DescribedAction {
  readonly actionID: ActionID;
  readonly installed: InstalledOperation;

  // Drawn before the action ran, while what it names was still there to read, or again once the
  // action erased some of that.
  readonly description: Question['description'];
  readonly reads: readonly SubjectRef[];

  // Whether the action changes data, which its result says once it is done. False before it runs.
  readonly changesData: boolean;
}

// Keeps the sentence and the text lines of a description, with known secrets cut, so they outlive the
// operation. An operation with secret input keeps nothing, because the words could quote the secret.
export async function writeDescribed(ktx: KernelWriteTx, action: DescribedAction): Promise<void> {
  if ((action.installed.operation.secret?.input?.length ?? 0) > 0) {
    return;
  }

  if (action.description.kind === 'failed') {
    return;
  }

  const drawn = action.description.value;

  await ktx.append({
    kind: ACTION_DESCRIBED,
    subject: { type: 'kernel.action', id: action.actionID },
    references: [
      { role: 'copies', target: { type: 'kernel.action', id: action.actionID } },
      ...action.reads.map((target) => ({ role: 'copies' as const, target })),
    ],
    clear: action.changesData ? { changesData: true } : {},
    payload: {
      sentence: ktx.scrubText(drawn.sentence),
      fields: drawn.fields.flatMap((field) =>
        'value' in field
          ? [{ label: ktx.scrubText(field.label), value: ktx.scrubText(field.value) }]
          : [],
      ),
    },
  });
}
