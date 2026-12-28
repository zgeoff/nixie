import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { parsePlainData } from '../../act/parse-plain-data.ts';
import { readActionInput } from '../../act/read-action-input.ts';
import { scrubJSON } from '../../act/scrub-json.ts';
import type { ActionInput } from '../../act/types.ts';
import type { JsonValue } from '../../core-tier/types.ts';
import type { KernelOperationEntry, KernelOpsKit } from '../../kernel-parts.ts';
import type { ActionResult, KernelOperations, OutputOf } from '../../types.ts';
import { KERNEL_OP_SCHEMAS } from '../kernel-op-schemas.ts';
import { READ_IMPACT } from './build-activity-entry.ts';
import { pickActionGate, readActionCheck } from './read-action-check.ts';

const DESCRIPTION = [
  'Reads what one past action was given and what it returned, by the ID that kernel.activity lists.',
  'result is null while the action has not ended. A result that expired or was forgotten reads as failed, and says which.',
  'input holds the edit when {{ owner.name }} edited the action, and says when it was forgotten or is damaged.',
].join(' ');

export function buildResultEntry(kit: KernelOpsKit): KernelOperationEntry {
  const operation: KernelOperations['kernel.result'] = {
    description: DESCRIPTION,
    input: KERNEL_OP_SCHEMAS.resultRequest,
    output: KERNEL_OP_SCHEMAS.resultOutput,
    refusal: KERNEL_OP_SCHEMAS.resultRefusal,
    describeRefusal: () => 'There is no such action.',
    impact: () => READ_IMPACT,
    describe: () => ({ sentence: 'Read what one action was given and returned.', fields: [] }),
    apply: async (tx, request) => {
      const ktx = kit.enter(tx);

      const row = await ktx.db
        .selectFrom('kernel_actions')
        .select([
          'action_id',
          'actor_id',
          'cause',
          'started_event_id',
          'input_event_id',
          'settled_event_id',
        ])
        .where('action_id', '=', request.actionID)
        .executeTakeFirst();

      if (row === undefined) {
        return { kind: 'refused', refusal: { code: 'unknown-action' } };
      }

      const gate = pickActionGate(kit.context, ktx.wired, tx.action);

      const isReadable = await readActionCheck(kit.context, ktx, gate, [row]);
      const isShown = await isReadable(row);

      // An action the caller may not see reads as one that doesn't exist.
      if (!isShown) {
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

      const heldBy =
        result?.kind === 'sending' ? await kit.parts().sends.readHeldBy(ktx, result.sendID) : [];

      const standing =
        result?.kind === 'sending' && heldBy.length > 0 ? { ...result, heldBy } : result;

      const shownResult = standing === null ? null : scrubResultValue(standing, ktx.scrubText);

      return {
        kind: 'done',
        value: { result: shownResult, input: buildShownInput(given.input, ktx.scrubText) },
      };
    },
  };

  return { operation, outside: null, impact: null, storesResult: false };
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

type ShownInput = OutputOf<KernelOperations['kernel.result']>['input'];

function buildShownInput(input: ActionInput, scrubText: (text: string) => string): ShownInput {
  return match(input)
    .returnType<ShownInput>()
    .with({ kind: 'present' }, (given) => ({
      kind: 'present',
      value: scrubValue(given.value, scrubText),
    }))
    .with({ kind: 'erased' }, () => ({ kind: 'forgotten' }))
    .with({ kind: 'damaged' }, () => ({ kind: 'damaged' }))
    .exhaustive();
}
