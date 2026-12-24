import type { JsonObject, SubjectRef } from '../core-tier/types.ts';
import type { InstalledOperation, KernelWriteTx } from '../kernel-parts.ts';
import { buildShownDescription } from '../questions/decisions/build-shown-description.ts';
import type { ActionID, Question } from '../types.ts';
import { ACTION_DESCRIBED } from './constants.ts';

export interface DescribedAction {
  readonly actionID: ActionID;
  readonly installed: InstalledOperation;

  // Drawn before the action ran, while what it names was still there to read, or again once the
  // action erased some of that.
  readonly description: Question['description'];
  readonly reads: readonly SubjectRef[];
  readonly isPrivate: boolean;

  // Whether the action changes data, which its result says once it is done. False before it runs.
  readonly changesData: boolean;

  // The subjects the action used or wrote, kept beside private words, so nixie can tell the feature
  // when the user opened the words about one of them.
  readonly touched: readonly SubjectRef[];
}

// Keeps the sentence and the text lines of a description, so they outlive the operation. A private
// line keeps its label alone, because the action's own input holds its words. An operation with
// secret input keeps nothing, because the words could quote the secret.
export async function writeDescribed(ktx: KernelWriteTx, action: DescribedAction): Promise<void> {
  if ((action.installed.operation.secret?.input?.length ?? 0) > 0) {
    return;
  }

  if (action.description.kind === 'failed') {
    return;
  }

  const shown = buildShownDescription(action.description.value);
  const hasPrivateLine = shown.fields.some((field) => field.isPrivate === true);
  const isOpenable = action.isPrivate || hasPrivateLine;

  await ktx.append({
    kind: ACTION_DESCRIBED,
    subject: { type: 'kernel.action', id: action.actionID },
    references: [
      { role: 'copies', target: { type: 'kernel.action', id: action.actionID } },
      ...action.reads.map((target) => ({ role: 'copies' as const, target })),
    ],
    clear: {
      isPrivate: action.isPrivate,
      ...(hasPrivateLine ? { hasPrivateLine } : {}),
      ...(action.changesData ? { changesData: true } : {}),
      ...(isOpenable && action.touched.length > 0
        ? { touched: action.touched.map((subject) => ({ type: subject.type, id: subject.id })) }
        : {}),
    },
    payload: {
      sentence: shown.sentence,
      fields: shown.fields.flatMap((field): JsonObject[] => {
        if (field.isPrivate === true) {
          return [{ label: field.label, isPrivate: true }];
        }

        return 'value' in field ? [{ label: field.label, value: field.value }] : [];
      }),
    },
  });
}
