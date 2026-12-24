import { pick } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { P, isMatching } from 'ts-pattern';
import type { JsonObject, JsonValue, SubjectRef } from '../core-tier/types.ts';
import type { KernelWriteTx } from '../kernel-parts.ts';
import type { ActionID, ActionResult } from '../types.ts';
import { ACTION_SETTLED } from './constants.ts';
import { isPrivateEnd } from './is-private-end.ts';
import type { ActionPrivacy } from './is-private-end.ts';
import { parsePlainData } from './parse-plain-data.ts';
import { pickMaskedEnd } from './pick-masked-end.ts';
import { scrubResult } from './scrub-result.ts';
import { scrubStrings } from './scrub-strings.ts';

export type SettledResult = Exclude<
  ActionResult,
  { kind: 'invalid' } | { kind: 'unreachable' } | { kind: 'stopped' } | { kind: 'diverged' }
>;

// Records the action's result, which sits in the payload, so forgetting the action forgets what it
// returned. The clear fields hold only its state and IDs. A routine read keeps no result, so nothing
// the user looked at is copied into history.
export function writeSettled(
  ktx: KernelWriteTx,
  actionID: ActionID,
  result: SettledResult,
  reads: readonly SubjectRef[],
): Promise<SettledResult> {
  return writeSettledAs(ktx, { actionID, result, reads, stored: { kind: 'whole' } });
}

// How a done result is kept: whole, as its kind alone, or with a value whose secret fields are
// marked as not kept. The caller still gets the whole result.
export type StoredForm =
  | { readonly kind: 'whole' }
  | { readonly kind: 'kind-only' }
  | { readonly kind: 'value'; readonly value: unknown };

export interface Settle {
  readonly actionID: ActionID;
  readonly result: SettledResult;
  readonly reads: readonly SubjectRef[];
  readonly stored: StoredForm;

  // The result with the private words that the result leaves out, which only the read that asks for
  // private words opens.
  readonly opened?: SettledResult;

  // Subjects the result came from beyond those it names itself.
  readonly sources?: readonly SubjectRef[];

  // The subjects its apply wrote, so a forget of one takes the input that holds its words.
  readonly writes?: readonly SubjectRef[];

  // Gives the action's key back, though its own result is not a deny that can be lifted.
  readonly freesKey?: true;

  // What the work that asked may ask for. A result that leaves more of the action to run keeps it,
  // so what runs later hears the same of its caller.
  readonly reach?: readonly string[];
}

export async function writeSettledAs(ktx: KernelWriteTx, settle: Settle): Promise<SettledResult> {
  const actionID = settle.actionID;
  const result = settle.result;
  const reads = settle.reads;

  const row = await ktx.db
    .selectFrom('kernel_actions')
    .select(['routine', 'is_summary_private', 'has_private_line', 'input_event_id'])
    .where('action_id', '=', actionID)
    .executeTakeFirstOrThrow();

  const freesKey =
    settle.freesKey === true || (result.kind === 'denied' && result.canRetry === true);

  const isRoutine = row.routine === 1 && result.kind === 'done';

  // Known secrets go before the plain-data check, so the caller and the log get the same result.
  const ended = markPrivateEnd(scrubResult(result, ktx.scrubText), {
    isSummaryPrivate: row.is_summary_private === 1,
    hasPrivateLine: row.has_private_line === 1,
  });

  // An edited action can fail with words the user typed, which whoever asked for it never gave. So
  // the result leaves them out for every reader.
  const masked = row.input_event_id === null ? null : pickMaskedEnd(ended);
  const kept = pickStoredResult(actionID, masked ?? ended);
  const opened = settle.opened ?? (masked === null ? undefined : ended);

  await ktx.append({
    kind: ACTION_SETTLED,
    subject: { type: 'kernel.action', id: actionID },
    clear: {
      state: kept.result.kind,
      reads: reads.map((read) => ({ type: read.type, id: read.id })),
      ...pickClearSources(kept.result, settle.sources ?? []),
      ...((settle.writes ?? []).length === 0
        ? {}
        : { writes: (settle.writes ?? []).map((wrote) => ({ type: wrote.type, id: wrote.id })) }),
      ...('earlierShortID' in kept.result ? pick(kept.result, ['earlierShortID']) : {}),
      ...(isRoutine ? { routine: true } : {}),
      ...(freesKey ? { freesKey: true } : {}),
      ...(kept.result.kind === 'done' && settle.stored.kind === 'value'
        ? { omitsSecret: true }
        : {}),
      ...(settle.reach === undefined ? {} : { reach: [...settle.reach] }),
    },
    payload: isRoutine
      ? { routine: true }
      : {
          ...pickPayload(kept, settle.stored, ktx.scrubText),
          ...(opened === undefined
            ? {}
            : { opened: pickStoredResult(actionID, scrubResult(opened, ktx.scrubText)).stored }),
        },
  });

  // The caller gets the secret output its operation declares whole; the log keeps none of it.
  return settle.stored.kind === 'value' && kept.result.kind === 'done' ? result : kept.result;
}

function markPrivateEnd(result: SettledResult, privacy: ActionPrivacy): SettledResult {
  return isPrivateEnd(result, privacy) &&
    isMatching({ kind: P.union('refused', 'failed', 'sent') }, result)
    ? { ...result, isPrivate: true }
    : result;
}

interface StoredResult {
  readonly result: SettledResult;
  readonly stored: JsonValue;
}

function pickStoredResult(actionID: ActionID, result: SettledResult): StoredResult {
  const plain = parsePlainData(result);

  if (plain.kind === 'valid') {
    return { result, stored: plain.input };
  }

  const failed: SettledResult = {
    kind: 'failed',
    actionID,
    reason: `the result is not plain data: ${plain.issue}`,
  };

  const fallback = parsePlainData(failed);

  invariant(fallback.kind === 'valid', 'a failed result is always plain data');

  return { result: failed, stored: fallback.input };
}

function pickPayload(
  kept: StoredResult,
  stored: StoredForm,
  scrubText: KernelWriteTx['scrubText'],
): JsonObject {
  if (kept.result.kind !== 'done' || stored.kind === 'whole') {
    return { result: kept.stored };
  }

  if (stored.kind === 'kind-only') {
    return { kept: 'kind' };
  }

  const plain = parsePlainData({ ...kept.result, value: scrubStrings(stored.value, scrubText) });

  invariant(plain.kind === 'valid', 'a result with digested fields is still plain data');

  return { result: plain.input };
}

// The sources stay readable once the payload is erased, so a forget can still follow them.
function pickClearSources(
  result: SettledResult,
  extra: readonly SubjectRef[],
): { sources?: JsonValue } {
  const named = 'sources' in result && result.sources !== undefined ? result.sources : [];
  const sources = [...named, ...extra];

  if (sources.length === 0) {
    return {};
  }

  return { sources: sources.map((source) => ({ type: source.type, id: source.id })) };
}
