import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { PRIVATE_OPENED } from '../../act/constants.ts';
import { isPrivateEnd } from '../../act/is-private-end.ts';
import { parsePlainData } from '../../act/parse-plain-data.ts';
import { readActionInput } from '../../act/read-action-input.ts';
import { scrubJSON } from '../../act/scrub-json.ts';
import type { ActionInput } from '../../act/types.ts';
import type { JsonValue } from '../../core-tier/types.ts';
import type { KernelOperationEntry, KernelOpsKit, KernelWriteTx } from '../../kernel-parts.ts';
import type { ActionID, ActionResult, KernelOperations, UserEdit } from '../../types.ts';
import { isPrivateResult } from '../decisions/is-private-result.ts';
import { pickShownInput } from '../decisions/pick-shown-input.ts';
import { KERNEL_OP_SCHEMAS } from '../kernel-op-schemas.ts';
import { READ_IMPACT } from './build-activity-entry.ts';

const DESCRIPTION = [
  'Reads what one past action was given and what it returned, by the ID that kernel.activity lists.',
  'result is null while the action has not ended. A result that expired or was forgotten reads as failed, and says which.',
  'input holds the edit when {{ owner.name }} edited the action, and says when it was forgotten, is private or is damaged.',
  'A private result reads only to the actor who asked for the action, and a private input to nobody.',
  'With showPrivate, {{ owner.name }} reads both, with the card that waits, private lines and all, and nixie notes when they did.',
].join(' ');

const ONLY_WHOEVER_ASKED = 'only whoever asked for this may read it';

export function buildResultEntry(kit: KernelOpsKit): KernelOperationEntry {
  const operation: KernelOperations['kernel.result'] = {
    description: DESCRIPTION,
    input: KERNEL_OP_SCHEMAS.resultRequest,
    output: KERNEL_OP_SCHEMAS.resultOutput,
    refusal: KERNEL_OP_SCHEMAS.resultRefusal,
    describeRefusal: () => 'There is no such action.',
    impact: () => READ_IMPACT,
    recordsUse: [PRIVATE_OPENED],
    describe: () => ({ sentence: 'Read what one action was given and returned.', fields: [] }),
    apply: async (tx, request) => {
      const ktx = kit.enter(tx);

      const row = await ktx.db
        .selectFrom('kernel_actions')
        .select([
          'operation',
          'actor_id',
          'started_event_id',
          'input_event_id',
          'settled_event_id',
          'described_event_id',
          'is_summary_private',
          'has_private_line',
        ])
        .where('action_id', '=', request.actionID)
        .executeTakeFirst();

      if (row === undefined) {
        return { kind: 'refused', refusal: { code: 'unknown-action' } };
      }

      const result =
        row.settled_event_id === null
          ? null
          : await kit.parts().actions.readResult(ktx, request.actionID);

      const given = await readActionInput(kit.context.log, ktx.tx, {
        startedEventID: row.started_event_id,
        editedEventID: row.input_event_id,
      });

      const installed = kit.context.operations.get(row.operation);
      const isAsker = row.actor_id === tx.action.actor.id;
      const mayBePrivate = installed === undefined || installed.operation.isPrivate !== undefined;

      const hasPrivateLine = await readHasPrivateLine(kit, ktx, {
        actionID: request.actionID,
        wasPrivate: row.has_private_line === 1,
        keptWords: row.described_event_id !== null && row.input_event_id === null,
        isWaiting: result === null || result.kind === 'asked',
        input: given.input,
      });

      const closed = pickShownInput({
        input: given.input,
        result,
        isSummaryPrivate: row.described_event_id === null ? null : row.is_summary_private === 1,
        mayBePrivate,
        hasPrivateLine,
      });

      const isOpening =
        request.showPrivate === true && tx.action.actor.id === kit.context.yourActorID;

      const opened =
        isOpening && closed.kind === 'private' && given.input.kind === 'present'
          ? given.input
          : null;

      // Read before the note, which is the only thing this read may write.
      const card = isOpening
        ? await kit.parts().questions.readPrivateCard(ktx, request.actionID)
        : null;

      const stored = await kit.parts().actions.readStoredResult(ktx, request.actionID);

      const sealed = isOpening ? (stored?.opened ?? null) : null;

      const openedResult =
        sealed === null || result === null ? sealed : { ...sealed, ...pickEdits(result) };

      // A result that is gone holds no words, so nothing opens then.
      const isMarkedPrivate = result !== null && 'isPrivate' in result && result.isPrivate;
      const isResultOpened = openedResult !== null || (isOpening && !isAsker && isMarkedPrivate);

      // An action that kept no words of its card can't say that they were public.
      const isSummaryPrivate =
        row.is_summary_private === 1 || (row.described_event_id === null && mayBePrivate);

      // nixie's own words for a result the log doesn't hold quote nothing.
      const isClosed =
        result !== null &&
        (isPrivateResult(result, row.is_summary_private === 1) ||
          (stored !== null && isPrivateEnd(stored.result, { isSummaryPrivate, hasPrivateLine })));

      if (opened !== null || isResultOpened) {
        await tx.append({
          kind: PRIVATE_OPENED,
          subject: { type: 'kernel.action', id: request.actionID },
          clear: { byActorID: tx.action.actor.id },
        });
      }

      const shown = opened ?? closed;

      const input =
        shown.kind === 'present'
          ? { kind: shown.kind, value: scrubValue(shown.value, ktx.scrubText) }
          : shown;

      if (result === null || isAsker || isOpening || !isClosed) {
        const heldBy =
          result?.kind === 'sending' ? await kit.parts().sends.readHeldBy(ktx, result.sendID) : [];

        const standing =
          result?.kind === 'sending' && heldBy.length > 0
            ? { ...result, heldBy }
            : (openedResult ?? result);

        const shownResult = standing === null ? null : scrubResultValue(standing, ktx.scrubText);

        return { kind: 'done', value: { result: shownResult, input, card } };
      }

      return {
        kind: 'done',
        value: {
          result: {
            kind: 'failed',
            actionID: request.actionID,
            reason: ONLY_WHOEVER_ASKED,
            ...(isMarkedPrivate ? { isPrivate: true } : {}),
          },
          input,
          card,
        },
      };
    },
  };

  return { operation, outside: null, impact: null, storesResult: false };
}

interface GivenAction {
  readonly actionID: ActionID;

  // whether a line was private when the action asked, or as the user approved it
  readonly wasPrivate: boolean;

  // whether the action kept the words of its card, and nobody edited its input since
  readonly keptWords: boolean;
  readonly isWaiting: boolean;
  readonly input: ActionInput;
}

// Whether a line of the action's card is private. The card is drawn again, because a line can turn
// private after the action asked. One that can't be drawn may hold a private line, unless the action
// ended with its words kept.
async function readHasPrivateLine(
  kit: KernelOpsKit,
  ktx: KernelWriteTx,
  given: GivenAction,
): Promise<boolean> {
  if (given.wasPrivate) {
    return true;
  }

  if (given.input.kind !== 'present') {
    return false;
  }

  const drawn = await kit.parts().actions.redraw(ktx, given.actionID, given.input.value);

  return drawn.description.kind === 'failed'
    ? given.isWaiting || !given.keptWords
    : drawn.description.value.fields.some((line) => line.isPrivate === true);
}

// The sealed result keeps no edits, so the opened one takes them from the result.
function pickEdits(result: ActionResult): { readonly edits?: readonly UserEdit[] } {
  return 'edits' in result && result.edits !== undefined ? { edits: result.edits } : {};
}

// A field name can be a word the user chose, so the names in a value are scrubbed too.
function scrubValue(value: unknown, scrubText: (text: string) => string): JsonValue | undefined {
  // a send can return nothing
  if (value === undefined) {
    return undefined;
  }

  const plain = parsePlainData(value);

  invariant(plain.kind === 'valid', 'the log keeps only plain JSON data');

  return scrubJSON(plain.input, scrubText);
}

function scrubResultValue(result: ActionResult, scrubText: (text: string) => string): ActionResult {
  return match(result)
    .returnType<ActionResult>()
    .with({ kind: 'done' }, (done) => ({ ...done, value: scrubValue(done.value, scrubText) }))
    .with({ kind: 'sent', outcome: { kind: 'done' } }, (sent) => ({
      ...sent,
      outcome: { ...sent.outcome, sent: scrubValue(sent.outcome.sent, scrubText) },
    }))
    .otherwise((other) => other);
}
