import invariant from 'tiny-invariant';
import type { JsonObject, JsonValue, SubjectRef } from '../core-tier/types.ts';
import type { KernelWriteTx } from '../kernel-parts.ts';
import type { ActionID, ActionResult } from '../types.ts';
import { collectTouched } from './collect-sources.ts';
import { ACTION_SETTLED } from './constants.ts';
import { parsePlainData } from './parse-plain-data.ts';
import { scrubResult } from './scrub-result.ts';
import { scrubStrings } from './scrub-strings.ts';

export type SettledResult = Exclude<
  ActionResult,
  { kind: 'invalid' } | { kind: 'unreachable' } | { kind: 'stopped' } | { kind: 'diverged' }
>;

// Records the action's result. The clear fields hold only its state and the subjects it read; the
// result sits in the payload, so forgetting the action forgets what it returned. A routine read
// keeps no result, so nothing the user looked at is copied into history.
export function writeSettled(
  ktx: KernelWriteTx,
  actionID: ActionID,
  result: SettledResult,
  reads: readonly SubjectRef[],
): Promise<SettledResult> {
  return writeSettledAs(ktx, { actionID, result, reads, stored: { kind: 'whole' } });
}

// How a done result is kept: whole, as its kind alone, or with a value whose secret fields are
// digests. The caller still gets the whole result.
export type StoredForm =
  | { readonly kind: 'whole' }
  | { readonly kind: 'kind-only' }
  | { readonly kind: 'value'; readonly value: unknown };

export interface Settle {
  readonly actionID: ActionID;
  readonly result: SettledResult;
  readonly reads: readonly SubjectRef[];
  readonly stored: StoredForm;

  // Subjects the result came from beyond those it names itself.
  readonly sources?: readonly SubjectRef[];
}

export async function writeSettledAs(ktx: KernelWriteTx, settle: Settle): Promise<SettledResult> {
  const actionID = settle.actionID;
  const result = settle.result;
  const reads = settle.reads;

  const row = await ktx.db
    .selectFrom('kernel_actions')
    .select('routine')
    .where('action_id', '=', actionID)
    .executeTakeFirstOrThrow();

  const isRoutine = row.routine === 1 && result.kind === 'done';

  // Known secrets go before the plain-data check, so the caller and the log get the same result.
  const kept = pickStoredResult(actionID, scrubResult(result, ktx.scrubText));

  await ktx.append({
    kind: ACTION_SETTLED,
    subject: { type: 'kernel.action', id: actionID },
    clear: {
      state: kept.result.kind,
      reads: reads.map((read) => ({ type: read.type, id: read.id })),
      ...pickClearSources(kept.result, reads, settle.sources ?? []),
      ...(isRoutine ? { routine: true } : {}),
    },
    payload: isRoutine ? { routine: true } : pickPayload(kept, settle.stored, ktx.scrubText),
  });

  // The caller gets the secret output its operation declares whole; the log keeps only its digests.
  return settle.stored.kind === 'value' && kept.result.kind === 'done' ? result : kept.result;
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

// The sources stay readable once the payload is erased, so a forget can still follow them. A refusal
// or a failure can quote anything the action read, so each read is a source.
function pickClearSources(
  result: SettledResult,
  reads: readonly SubjectRef[],
  extra: readonly SubjectRef[],
): { sources?: JsonValue } {
  const named = 'sources' in result && result.sources !== undefined ? result.sources : [];
  const quoted = result.kind === 'refused' || result.kind === 'failed' ? reads : [];
  const sources = collectTouched({ reads: [...named, ...quoted, ...extra], writes: [] });

  if (sources.length === 0) {
    return {};
  }

  return { sources: sources.map((source) => ({ type: source.type, id: source.id })) };
}
