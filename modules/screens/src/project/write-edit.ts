import { FILE_SUBJECT_TYPE } from '@heynixie/files';
import type { Files } from '@heynixie/files';
import type { SubjectRef } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import type { AddedFile } from '../events/constants.ts';
import type { PictureLibrary, ScreensLimits, ScreensWrite } from '../types.ts';
import type { WidgetVersions } from '../widgets/create-widget-versions.ts';
import { readWidgetNames } from '../widgets/read-widget-names.ts';
import type { EditRefusal, StagedCopy, StagedEdit } from './types.ts';

export interface EditWriteParts {
  readonly files: Pick<Files, 'save'>;
  readonly versions: WidgetVersions;
  readonly library: PictureLibrary | null;
  readonly limits: ScreensLimits;
}

export type WrittenEdit =
  | { readonly kind: 'written'; readonly widget: SubjectRef; readonly revision: number }
  | { readonly kind: 'refused'; readonly refusal: EditRefusal };

// Writes one new revision with its files, or a refusal and nothing. An edit that changes nothing gives
// the revision that is there.
export async function writeEdit(
  tx: ScreensWrite,
  parts: EditWriteParts,
  staged: StagedEdit,
): Promise<WrittenEdit> {
  const nameRefusal = await readNameRefusal(tx, parts.versions, staged);
  const sizeRefusal = await readSizeRefusal(tx, parts.limits, staged);

  const refusal = nameRefusal ?? sizeRefusal;

  if (refusal !== null) {
    return { kind: 'refused', refusal };
  }

  const added = await readAdded(tx, parts.library, staged.added);

  const options = { clear: { added } };
  const widget = staged.widget;

  const result =
    widget === null
      ? await parts.versions.write(tx, staged.body, options)
      : await parts.versions.edit(
          tx,
          { type: parts.versions.subjectType, id: widget.widgetID },
          { base: widget.base, body: staged.body },
          options,
        );

  if (result.kind === 'unchanged') {
    return { kind: 'written', widget: result.item.item, revision: result.item.version };
  }

  if (result.kind !== 'applied') {
    return { kind: 'refused', refusal: toEditRefusal(result) };
  }

  await writeFiles(tx, parts.files, result.item.item, staged.added);

  return { kind: 'written', widget: result.item.item, revision: result.item.version };
}

async function readNameRefusal(
  tx: ScreensWrite,
  versions: WidgetVersions,
  staged: StagedEdit,
): Promise<EditRefusal | null> {
  const names = await readWidgetNames(tx, versions);

  const name = staged.body.name;

  const isTaken = names.some(
    (other) => other.name === name && other.widgetID !== staged.widget?.widgetID,
  );

  return isTaken ? { kind: 'name-taken', name } : null;
}

async function readSizeRefusal(
  tx: ScreensWrite,
  limits: ScreensLimits,
  staged: StagedEdit,
): Promise<EditRefusal | null> {
  const added = staged.added.reduce((sum, file) => sum + file.bytes, 0);

  const held = await tx.db
    .selectFrom('screens_widget_files')
    .select(['widget_id', (eb) => eb.fn.sum<number>('bytes').as('bytes')])
    .groupBy('widget_id')
    .execute();

  const total = held.reduce((sum, row) => sum + row.bytes, 0);
  const own = held.find((row) => row.widget_id === staged.widget?.widgetID)?.bytes ?? 0;

  if (added > 0 && own + added > limits.projectBytes) {
    return { kind: 'too-large', limit: 'project' };
  }

  return added > 0 && total + added > limits.totalBytes
    ? { kind: 'too-large', limit: 'total' }
    : null;
}

type AddedClear = { -readonly [K in keyof AddedFile]: AddedFile[K] };

async function readAdded(
  tx: ScreensWrite,
  library: PictureLibrary | null,
  copies: readonly StagedCopy[],
): Promise<AddedClear[]> {
  const added: AddedClear[] = [];

  for (const copy of copies) {
    const original = library === null ? null : copy.originalID;

    const isPhoto =
      original === null || library === null ? false : await library.isPhoto(tx.wired, original);

    added.push({ fileID: copy.fileID, digest: copy.digest, bytes: copy.bytes, isPhoto });
  }

  return added;
}

type NotApplied = Exclude<
  Awaited<ReturnType<WidgetVersions['edit']>>,
  { kind: 'applied' | 'unchanged' }
>;

function toEditRefusal(result: NotApplied): EditRefusal {
  return match(result)
    .returnType<EditRefusal>()
    .with({ kind: 'stale' }, (stale) => ({ kind: 'stale', revision: stale.current }))
    .with({ kind: 'missing' }, { kind: 'damaged' }, () => ({ kind: 'missing' }))
    .with({ kind: 'refused' }, (refused) => ({ kind: 'bad-widget', problems: [refused.message] }))
    .exhaustive();
}

async function writeFiles(
  tx: ScreensWrite,
  files: Pick<Files, 'save'>,
  widget: SubjectRef,
  added: readonly StagedCopy[],
): Promise<void> {
  for (const copy of added) {
    const original =
      copy.originalID === null ? [] : [{ type: FILE_SUBJECT_TYPE, id: copy.originalID }];

    await files.save(
      tx.wired,
      { staged: copy.fileID },
      { copies: [widget, ...original], isListed: false },
    );
  }
}
