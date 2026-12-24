import type { InstalledOperation, KernelReadTx, KernelWriteTx } from '../kernel-parts.ts';
import type { ActionID } from '../types.ts';
import { drawDescription } from './draw-description.ts';
import type { ActionPrivacy } from './is-private-end.ts';
import { isUnreadableRecord } from './is-unreadable-record.ts';
import { parseActInput } from './parse-act-input.ts';
import { readActionView } from './read-action-view.ts';
import type { ActDeps, CardContacts } from './types.ts';

// The lines about places name no private word, so the card is drawn without them.
const NO_CONTACTS: CardContacts = { fields: [], contacts: [], reads: [] };

export interface PrivacyRequest {
  readonly actionID: ActionID;
  readonly installed: InstalledOperation;

  // Each input whose words an error of the action can quote, parsed.
  readonly values: readonly unknown[];

  // Whether somebody but the actor who asked hears how the action ends, such as in the reply to its
  // approval.
  readonly isShared: boolean;
}

// Whether an error of the action can quote private words. A card drawn from any of its inputs can
// hold a private line that the kept words don't show, such as before the action asked. One that can't
// be drawn may hold one too.
export async function readActionPrivacy(
  deps: ActDeps,
  ktx: KernelReadTx | KernelWriteTx,
  request: PrivacyRequest,
): Promise<ActionPrivacy> {
  const row = await readKeptPrivacy(ktx, request.actionID);

  // An action that ended before its card was kept can't say that its words were public.
  const mayBePrivate =
    request.isShared && !row.hasWords && request.installed.operation.isPrivate !== undefined;

  const kept = { ...row, isSummaryPrivate: row.isSummaryPrivate || mayBePrivate };

  if (kept.hasPrivateLine) {
    return kept;
  }

  for (const value of request.values) {
    const drawn = await drawDescription(deps, ktx.tx, {
      installed: request.installed,
      value,
      cardContacts: NO_CONTACTS,
    });

    const card = drawn.description;

    if (card.kind === 'failed' || card.value.fields.some((line) => line.isPrivate === true)) {
      return { ...kept, hasPrivateLine: true };
    }
  }

  return kept;
}

// The same for the input the action holds now, and for one the user edited it to. An action whose
// operation has gone, or whose record is damaged, may hold a private line unless its words are kept.
export async function readHeldPrivacy(
  deps: ActDeps,
  ktx: KernelReadTx | KernelWriteTx,
  actionID: ActionID,
  edited: readonly unknown[] = [],
): Promise<ActionPrivacy> {
  const kept = await readKeptPrivacy(ktx, actionID);

  if (kept.hasPrivateLine) {
    return kept;
  }

  const view = await readViewOrNull(deps, ktx, actionID);

  const installed = view === null ? undefined : deps.context.operations.get(view.operation);

  if (view === null || installed === undefined) {
    return { ...kept, hasPrivateLine: !kept.hasWords };
  }

  const inputs = [...(view.input.kind === 'present' ? [view.input.value] : []), ...edited];
  const parsed = inputs.map((input) => parseActInput(installed.operation, input));
  const values = parsed.flatMap((input) => (input.kind === 'parsed' ? [input.value] : []));

  return values.length < inputs.length
    ? { ...kept, hasPrivateLine: true }
    : readActionPrivacy(deps, ktx, { actionID, installed, values, isShared: true });
}

// Whether an error of the action's own code can quote private words.
export async function readIsFailurePrivate(
  deps: ActDeps,
  ktx: KernelReadTx | KernelWriteTx,
  actionID: ActionID,
  edited: readonly unknown[] = [],
): Promise<boolean> {
  const privacy = await readHeldPrivacy(deps, ktx, actionID, edited);

  return privacy.isSummaryPrivate || privacy.hasPrivateLine;
}

interface KeptPrivacy extends ActionPrivacy {
  // Whether the log keeps the words of the action's card.
  readonly hasWords: boolean;
}

async function readKeptPrivacy(
  ktx: KernelReadTx | KernelWriteTx,
  actionID: ActionID,
): Promise<KeptPrivacy> {
  const row = await ktx.db
    .selectFrom('kernel_actions')
    .select(['is_summary_private', 'has_private_line', 'described_event_id'])
    .where('action_id', '=', actionID)
    .executeTakeFirstOrThrow();

  return {
    isSummaryPrivate: row.is_summary_private === 1,
    hasPrivateLine: row.has_private_line === 1,
    hasWords: row.described_event_id !== null,
  };
}

async function readViewOrNull(
  deps: ActDeps,
  ktx: KernelReadTx | KernelWriteTx,
  actionID: ActionID,
): ReturnType<typeof readActionView> {
  try {
    return await readActionView(deps, ktx, actionID);
  } catch (error) {
    if (isUnreadableRecord(error)) {
      return null;
    }

    throw error;
  }
}
