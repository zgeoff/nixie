import type { SubjectRef } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { buildCanonicalJSON } from '../json/build-canonical-json.ts';
import { toJsonBody } from '../json/to-json-body.ts';
import { pickChangeStep } from '../steps/pick-change-step.ts';
import { readItemRow } from '../tables/read-item-row.ts';
import type { VersionsContext, VersionsWriter } from '../tx/types.ts';
import type { ChangeOptions, EditRequest, VersionsResult } from '../types.ts';
import { parseChangeBody } from './parse-change-body.ts';
import { readApplied } from './read-applied.ts';
import { readVersioned } from './read-versioned.ts';

export interface EditCall<Body> {
  readonly item: SubjectRef;
  readonly edit: EditRequest<Body>;
  readonly options: ChangeOptions;
}

export async function writeEdit<Body>(
  writer: VersionsWriter<Body>,
  context: VersionsContext<Body>,
  call: EditCall<Body>,
): Promise<VersionsResult<Body>> {
  const item = call.item;
  const edit = call.edit;
  const options = call.options;

  const row = await readItemRow(writer.db, context.names, item.id);

  if (row === null || row.is_forgotten === 1) {
    return { kind: 'missing' };
  }

  if (row.version !== edit.base) {
    return { kind: 'stale', current: row.version };
  }

  const current = await readVersioned(writer, context, item.id, null);

  if (current.kind !== 'found') {
    return current.kind === 'damaged' ? current : { kind: 'missing' };
  }

  const parsed = parseChangeBody(context, edit.body);

  if (parsed.kind === 'refused') {
    return { kind: 'refused', code: parsed.code, message: parsed.message };
  }

  const isSameBody =
    buildCanonicalJSON(parsed.sealed) === buildCanonicalJSON(toJsonBody(current.item.body));

  const facts = { version: row.version, isRetired: row.is_retired === 1, isForgotten: false };

  const settled = match(pickChangeStep(facts, edit.base, { kind: 'edit', isSameBody }))
    .returnType<VersionsResult<Body> | null>()
    .with('missing', () => ({ kind: 'missing' }))
    .with('stale', () => ({ kind: 'stale', current: row.version }))
    .with('unchanged', () => ({ kind: 'unchanged', item: current.item }))
    .with('apply', () => null)
    .exhaustive();

  if (settled !== null) {
    return settled;
  }

  const refusal = await writer.check({
    kind: 'edit',
    item,
    before: current.item,
    after: parsed.body,
    flag: null,
    undoes: null,
  });

  if (refusal !== null) {
    return { kind: 'refused', ...refusal };
  }

  const envelope = await writer.appendChange({
    change: 'edit',
    itemID: item.id,
    version: row.version + 1,
    body: parsed.sealed,
    flag: null,
    undoes: null,
    references: options.references ?? [],
    clear: options.clear ?? {},
  });

  return readApplied(writer, context, envelope);
}
