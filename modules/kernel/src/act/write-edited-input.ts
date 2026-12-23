import type { JsonValue, SubjectRef } from '../core-tier/types.ts';
import type { InstalledOperation, KernelWriteTx } from '../kernel-parts.ts';
import type { ActionID, UserEdit } from '../types.ts';
import { buildStoredInput } from './build-stored-input.ts';
import { ACTION_EDITED } from './constants.ts';
import type { ActDeps } from './types.ts';

export interface EditedAction {
  readonly actionID: ActionID;
  readonly installed: InstalledOperation;
  readonly plain: JsonValue;
  readonly inputDigest: string;
  readonly edits: readonly UserEdit[];

  // The subjects the approved card was drawn from, so a forget of one erases the edit too.
  readonly reads: readonly SubjectRef[];
}

// Records the input an approval edited the action to, so each later check of the action, such as
// its send's attempt check, judges what ran, and the action's result says what the user changed.
// Returns false, and writes nothing, for an approval of the input as it was asked.
export async function writeEditedInput(
  deps: ActDeps,
  ktx: KernelWriteTx,
  edited: EditedAction,
): Promise<boolean> {
  const row = await ktx.db
    .selectFrom('kernel_actions')
    .select('input_digest')
    .where('action_id', '=', edited.actionID)
    .executeTakeFirstOrThrow();

  if (row.input_digest === edited.inputDigest) {
    return false;
  }

  await ktx.append({
    kind: ACTION_EDITED,
    subject: { type: 'kernel.action', id: edited.actionID },
    references: edited.reads.map((target) => ({ role: 'copies' as const, target })),
    clear: {
      inputDigest: edited.inputDigest,
      ...(edited.edits.some((change) => change.isPrivate === true) ? { hasPrivateLine: true } : {}),
    },
    payload: {
      input: buildStoredInput(deps, edited.installed, edited.plain),
      edits: edited.edits.map((change) => ({ ...change, path: [...change.path] })),
    },
  });

  return true;
}
