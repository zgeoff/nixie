import type { PrepareContext } from '@heynixie/kernel';
import { applyTextEdit } from '@heynixie/text-edit';
import { P, match } from 'ts-pattern';
import { WIDGET_LIMITS } from '../constants.ts';
import type { ScreensScope } from '../types.ts';
import type { WidgetBody } from '../widgets/constants.ts';
import { buildEditRefusal } from './build-edit-refusal.ts';
import { buildEditedFiles } from './build-edited-files.ts';
import type { FileStep } from './build-edited-files.ts';
import { pickMediaType } from './pick-media-type.ts';
import type { EditFile, NewFile, ProjectChange, ProjectParts, RefusedEdit } from './types.ts';

export type ReadFiles =
  | { readonly kind: 'edited'; readonly files: readonly EditFile[] }
  | RefusedEdit;

// Applies the changes to the files in order, reading only the bytes that a change needs.
export async function readEditedFiles(
  context: PrepareContext<ScreensScope>,
  parts: ProjectParts,
  body: WidgetBody,
  changes: readonly ProjectChange[],
): Promise<ReadFiles> {
  let files: readonly EditFile[] = body.files;

  for (const change of changes) {
    const step = await readStep(context, parts, files, change);

    if (step.kind === 'refused') {
      return step;
    }

    const edited =
      step.kind === 'step'
        ? buildEditedFiles(files, [step.step])
        : ({ kind: 'edited', files } as const);

    if (edited.kind === 'refused') {
      return edited;
    }

    files = edited.files;
  }

  return { kind: 'edited', files };
}

type ReadStep =
  | { readonly kind: 'step'; readonly step: FileStep<EditFile> }
  | { readonly kind: 'no-step' }
  | RefusedEdit;

// Turns a change into a step with the bytes it needs. A change of the name or the manifest has none.
function readStep(
  context: PrepareContext<ScreensScope>,
  parts: ProjectParts,
  files: readonly EditFile[],
  change: ProjectChange,
): Promise<ReadStep> {
  return match(change)
    .returnType<Promise<ReadStep>>()
    .with({ put: P.any }, (one) => readPut(context, parts, one.put))
    .with({ replace: P.any }, (one) => readReplace(context, parts, files, one.replace))
    .with({ move: P.any }, { remove: P.any }, (step) => Promise.resolve({ kind: 'step', step }))
    .with({ manifest: P.any }, { name: P.any }, () => Promise.resolve({ kind: 'no-step' }))
    .exhaustive();
}

async function readPut(
  context: PrepareContext<ScreensScope>,
  parts: ProjectParts,
  put: Extract<ProjectChange, { put: unknown }>['put'],
): Promise<ReadStep> {
  const mediaType = put.mediaType ?? null;

  if (put.fileID === undefined) {
    const file: NewFile = {
      path: put.path,
      mediaType: mediaType ?? pickMediaType(put.path, 'text/plain'),
      data: new TextEncoder().encode(put.text ?? ''),
      originalID: null,
    };

    return { kind: 'step', step: { put: file } };
  }

  const read = await parts.files.readBytes(context, put.fileID);

  if (read.kind !== 'read') {
    return buildEditRefusal({ kind: 'no-original', fileID: put.fileID });
  }

  const file: NewFile = {
    path: put.path,
    mediaType: mediaType ?? read.file.mediaType,
    data: read.bytes,
    originalID: put.fileID,
  };

  return { kind: 'step', step: { put: file } };
}

async function readReplace(
  context: PrepareContext<ScreensScope>,
  parts: ProjectParts,
  files: readonly EditFile[],
  change: Extract<ProjectChange, { replace: unknown }>['replace'],
): Promise<ReadStep> {
  const path = change.path;
  const file = files.find((entry) => entry.path === path);

  if (file === undefined) {
    return buildEditRefusal({ kind: 'no-file', path });
  }

  const data = 'data' in file ? file.data : await readHeld(context, parts, file.fileID);
  const text = data === null ? null : parseText(data);

  if (text === null) {
    return buildEditRefusal({ kind: 'no-match', path });
  }

  const edited = applyTextEdit(
    text,
    { changes: [{ find: change.find, replace: change.replace }] },
    WIDGET_LIMITS.bytes,
  );

  if (edited.kind === 'refused') {
    return edited.refusal.kind === 'too-long'
      ? buildEditRefusal({ kind: 'too-large', limit: 'file' })
      : buildEditRefusal({ kind: 'no-match', path });
  }

  const next: NewFile = {
    path,
    mediaType: file.mediaType,
    data: new TextEncoder().encode(edited.text),
    originalID: file.originalID,
    changedID: 'data' in file ? (file.changedID ?? null) : file.fileID,
  };

  return { kind: 'step', step: { put: next } };
}

async function readHeld(
  context: PrepareContext<ScreensScope>,
  parts: ProjectParts,
  fileID: string,
): Promise<Uint8Array | null> {
  const read = await parts.files.readOwn(context, fileID);

  return read.kind === 'read' ? read.bytes : null;
}

function parseText(data: Uint8Array): string | null {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data);
  } catch {
    return null;
  }
}
