import type { Files } from '@heynixie/files';
import type { SubjectRef } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import type { AddedFile } from '../events/constants.ts';
import { readOriginals } from '../pictures/read-originals.ts';
import type { PictureLibrary, ScreensApply, ScreensLimits, ScreensWrite } from '../types.ts';
import type { WidgetVersions } from '../widgets/create-widget-versions.ts';
import { readWidgetNames } from '../widgets/read-widget-names.ts';
import type { EditRefusal, StagedCopy, StagedEdit } from './types.ts';

export interface EditWriteParts {
  readonly files: Pick<Files, 'save' | 'readMadeWith'>;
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
  tx: ScreensApply,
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

  await writeFiles(tx, parts, result.item.item, staged.added);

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
  tx: ScreensApply,
  library: PictureLibrary | null,
  copies: readonly StagedCopy[],
): Promise<AddedClear[]> {
  const added: AddedClear[] = [];

  for (const copy of copies) {
    const isPhoto = await readIsPhoto(tx, library, copy);

    added.push({ fileID: copy.fileID, digest: copy.digest, bytes: copy.bytes, isPhoto });
  }

  return added;
}

// A file that was changed in place keeps its mark, because whoever changes it may not be able to open
// the original.
async function readIsPhoto(
  tx: ScreensApply,
  library: PictureLibrary | null,
  copy: StagedCopy,
): Promise<boolean> {
  if (library === null || copy.originalID === null) {
    return false;
  }

  const changed =
    copy.changedID === null
      ? undefined
      : await tx.db
          .selectFrom('screens_widget_files')
          .select('is_photo')
          .where('file_id', '=', copy.changedID)
          .executeTakeFirst();

  return changed === undefined ? library.isPhoto(tx, copy.originalID) : changed.is_photo === 1;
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
  parts: Pick<EditWriteParts, 'files' | 'library'>,
  widget: SubjectRef,
  added: readonly StagedCopy[],
): Promise<void> {
  for (const copy of added) {
    const originals =
      copy.originalID === null ? [] : await readOriginals(tx, parts, copy.originalID);

    await parts.files.save(
      tx.wired,
      { staged: copy.fileID },
      { copies: [widget, ...originals], isListed: false },
    );
  }
}
