import { match } from 'ts-pattern';
import { toJsonBody } from '../json/to-json-body.ts';
import { pickUndoStep } from '../steps/pick-undo-step.ts';
import type { UndoStep, UndoTarget } from '../steps/pick-undo-step.ts';
import { parseVersionLinks } from '../tables/parse-version-links.ts';
import type { VersionLinks } from '../tables/parse-version-links.ts';
import { readItemRow } from '../tables/read-item-row.ts';
import { readUndoFacts } from '../tables/read-undo-facts.ts';
import type { UndoFacts } from '../tables/read-undo-facts.ts';
import { readVersionRow } from '../tables/read-version-row.ts';
import type { VersionsContext, VersionsWriter } from '../tx/types.ts';
import type { ChangeOptions, ItemRow, Versioned, VersionsResult } from '../types.ts';
import { readApplied } from './read-applied.ts';
import { readVersioned } from './read-versioned.ts';

export async function writeUndo<Body>(
  writer: VersionsWriter<Body>,
  context: VersionsContext<Body>,
  changeID: string,
  options: ChangeOptions,
): Promise<VersionsResult<Body>> {
  const facts = await readUndoFacts(writer.db, context.names, changeID);

  const row =
    facts === null ? null : await readItemRow(writer.db, context.names, facts.change.item_id);

  const step = pickUndoStep(buildUndoTarget(facts, row));

  if (step.kind === 'missing' || row === null) {
    return { kind: 'missing' };
  }

  if (step.kind === 'stale') {
    return { kind: 'stale', current: row.version };
  }

  const current = await readVersioned(writer, context, row.item_id, null);

  if (current.kind !== 'found') {
    return current.kind === 'damaged' ? current : { kind: 'missing' };
  }

  if (step.kind === 'unchanged') {
    return { kind: 'unchanged', item: current.item };
  }

  const reversal = await readReversal(writer, context, row, step);

  if (reversal.kind !== 'ready') {
    return reversal;
  }

  return writeReversal(writer, context, { current: current.item, changeID, reversal, options });
}

function buildUndoTarget(facts: UndoFacts | null, row: ItemRow | null): UndoTarget | null {
  if (facts === null || row === null) {
    return null;
  }

  const change = facts.change;

  return {
    kind: change.kind,
    version: change.version,
    flag: change.flag === null ? null : { name: change.flag, on: change.is_on === 1 },
    isUndone: facts.isUndone,
    isLatest: facts.isLatest,
    isItemForgotten: row.is_forgotten === 1,
  };
}

// An edit's reversal carries back the references and clear fields of the version it restores.
type Reversal<Body> =
  | {
      readonly kind: 'ready';
      readonly change: 'retire' | 'restore' | 'flag' | 'edit';
      readonly version: number;
      readonly body: Body | null;
      readonly flag: { readonly name: string; readonly on: boolean } | null;
      readonly links: VersionLinks | null;
    }
  | { readonly kind: 'missing' }
  | { readonly kind: 'refused'; readonly code: string; readonly message: string }
  | { readonly kind: 'damaged'; readonly eventID: string; readonly detail: string };

type ReversalStep = Exclude<UndoStep, { kind: 'missing' | 'stale' | 'unchanged' }>;

async function readReversal<Body>(
  writer: VersionsWriter<Body>,
  context: VersionsContext<Body>,
  row: ItemRow,
  step: ReversalStep,
): Promise<Reversal<Body>> {
  if (step.kind !== 'edit') {
    return match(step)
      .returnType<Reversal<Body>>()
      .with({ kind: 'retire' }, { kind: 'restore' }, (state) => ({
        kind: 'ready',
        change: state.kind,
        version: row.version,
        body: null,
        flag: null,
        links: null,
      }))
      .with({ kind: 'flag' }, (flag) => ({
        kind: 'ready',
        change: 'flag',
        version: row.version,
        body: null,
        flag: { name: flag.name, on: flag.on },
        links: null,
      }))
      .exhaustive();
  }

  const earlier = await readVersioned(writer, context, row.item_id, step.toVersion);
  const earlierRow = await readVersionRow(writer.db, context.names, row.item_id, step.toVersion);

  if (earlier.kind === 'forgotten') {
    return {
      kind: 'refused',
      code: 'version-forgotten',
      message: `version ${step.toVersion} of this item was forgotten, so an undo can't restore it`,
    };
  }

  if (earlier.kind !== 'found' || earlierRow === null) {
    return earlier.kind === 'damaged' ? earlier : { kind: 'missing' };
  }

  return {
    kind: 'ready',
    change: 'edit',
    version: row.version + 1,
    body: earlier.item.body,
    flag: null,
    links: parseVersionLinks(earlierRow),
  };
}

interface ReversalCall<Body> {
  readonly current: Versioned<Body>;
  readonly changeID: string;
  readonly reversal: Extract<Reversal<Body>, { kind: 'ready' }>;
  readonly options: ChangeOptions;
}

async function writeReversal<Body>(
  writer: VersionsWriter<Body>,
  context: VersionsContext<Body>,
  call: ReversalCall<Body>,
): Promise<VersionsResult<Body>> {
  const current = call.current;
  const changeID = call.changeID;
  const reversal = call.reversal;
  const options = call.options;

  const refusal = await writer.check({
    kind: reversal.change,
    item: current.item,
    before: current,
    after: reversal.body,
    flag: reversal.flag,
    undoes: changeID,
  });

  if (refusal !== null) {
    return { kind: 'refused', ...refusal };
  }

  const envelope = await writer.appendChange({
    change: reversal.change,
    itemID: current.item.id,
    version: reversal.version,
    body: reversal.body === null ? null : toJsonBody(reversal.body),
    flag: reversal.flag,
    undoes: changeID,
    references: options.references ?? reversal.links?.references ?? [],
    clear: options.clear ?? reversal.links?.clear ?? {},
  });

  return readApplied(writer, context, envelope);
}
