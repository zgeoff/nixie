import type { SubjectRef } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { pickChangeStep } from '../steps/pick-change-step.ts';
import type { ChangeRequest } from '../steps/pick-change-step.ts';
import { readItemRow } from '../tables/read-item-row.ts';
import type { VersionsContext, VersionsWriter } from '../tx/types.ts';
import type { ChangeOptions, VersionsResult } from '../types.ts';
import { readApplied } from './read-applied.ts';
import { readVersioned } from './read-versioned.ts';

type StateRequest =
  | { readonly kind: 'retire' }
  | { readonly kind: 'restore' }
  | { readonly kind: 'flag'; readonly name: string; readonly on: boolean };

export interface StateCall {
  readonly item: SubjectRef;
  readonly base: number;
  readonly request: StateRequest;
  readonly options: ChangeOptions;
}

// Retire, restore and flag keep the version and the body, and change only the item's state.
export async function writeState<Body>(
  writer: VersionsWriter<Body>,
  context: VersionsContext<Body>,
  call: StateCall,
): Promise<VersionsResult<Body>> {
  const item = call.item;
  const base = call.base;
  const request = call.request;
  const options = call.options;

  const row = await readItemRow(writer.db, context.names, item.id);

  if (row === null || row.is_forgotten === 1) {
    return { kind: 'missing' };
  }

  if (row.version !== base) {
    return { kind: 'stale', current: row.version };
  }

  const current = await readVersioned(writer, context, item.id, null);

  if (current.kind !== 'found') {
    return current.kind === 'damaged' ? current : { kind: 'missing' };
  }

  const changeRequest: ChangeRequest =
    request.kind === 'flag'
      ? { kind: 'flag', isOn: current.item.flags.includes(request.name), on: request.on }
      : request;

  const facts = { version: row.version, isRetired: row.is_retired === 1, isForgotten: false };

  const settled = match(pickChangeStep(facts, base, changeRequest))
    .returnType<VersionsResult<Body> | null>()
    .with('missing', () => ({ kind: 'missing' }))
    .with('stale', () => ({ kind: 'stale', current: row.version }))
    .with('unchanged', () => ({ kind: 'unchanged', item: current.item }))
    .with('apply', () => null)
    .exhaustive();

  if (settled !== null) {
    return settled;
  }

  const flag = request.kind === 'flag' ? { name: request.name, on: request.on } : null;

  const refusal = await writer.check({
    kind: request.kind,
    item,
    before: current.item,
    after: null,
    flag,
    undoes: null,
  });

  if (refusal !== null) {
    return { kind: 'refused', ...refusal };
  }

  const envelope = await writer.appendChange({
    change: request.kind,
    itemID: item.id,
    version: row.version,
    body: null,
    flag,
    undoes: null,
    references: options.references ?? [],
    clear: options.clear ?? {},
  });

  return readApplied(writer, context, envelope);
}
