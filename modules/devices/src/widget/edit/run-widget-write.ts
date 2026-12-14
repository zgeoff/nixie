import type { Change, Snapshot } from '@heynixie/projects';
import type { z } from 'zod';
import { manifestPath, readDraft } from '../read/read-draft';
import type { FileData } from '../read/read-draft';
import { readWidget } from '../read/read-widget';
import { refuseWidget } from '../refuse-widget';
import { manifestSchema } from '../schema/manifest-schema';
import type { editSchema, writeSchema } from '../schema/manifest-schema';
import type { Manifest, WidgetContext, WidgetRefusal, WidgetResult } from '../types';
import { readFileChange } from './read-file-change';
import { writeDraft } from './write-draft';

type Write = z.output<typeof writeSchema>;

type Edit = z.output<typeof editSchema>;

export async function runWidgetWrite(
  ctx: WidgetContext,
  input: Write | Edit,
): Promise<WidgetResult> {
  const current =
    input.widget === undefined ? null : await readWidget(ctx.options.log, input.widget);

  if (input.widget !== undefined && !current) {
    return refuseWidget('MISSING', 'No widget has that ID or name.');
  }

  if (current && input.revision !== current.row.draft) {
    return refuseWidget('STALE', 'Read the current draft before editing.', {
      revision: current.row.draft,
    });
  }

  const expected = current ? { project: current.row.widget_id, revision: current.row.draft } : null;

  if ('changes' in input) {
    if (!expected) {
      return refuseWidget('MISSING', 'Give the widget ID to edit.');
    }

    return runEdit(ctx, input, expected);
  }

  const { widget, revision, copyFrom, files, ...metadata } = input;

  if (copyFrom !== undefined) {
    if (!expected || files !== undefined || Object.keys(metadata).length > 0) {
      return refuseWidget(
        'INVALID_RESTORE',
        'Supply only widget, revision and copyFrom to restore.',
      );
    }

    const previous = await readDraft(ctx.projects, {
      project: expected.project,
      revision: copyFrom,
    });

    if ('refusalCode' in previous) {
      return previous;
    }

    return writeDraft(ctx, { expected, restore: copyFrom }, previous.manifest.name);
  }

  if (
    files === undefined ||
    metadata.name === undefined ||
    (widget === undefined && revision !== undefined)
  ) {
    return refuseWidget(
      'INVALID_WRITE',
      'Give a name and files. Replacing a widget also needs its ID and current revision.',
    );
  }

  const manifest = manifestSchema.parse(metadata);
  const changes: Change[] = [];

  const tree = new Map<string, FileData>();

  for (const file of files) {
    if (tree.has(file.path)) {
      return refuseWidget('DUPLICATE_PATH', `Repeated path ${file.path}.`);
    }

    const put = await readFileChange(ctx, file.path, file);

    if ('refusalCode' in put) {
      return put;
    }

    tree.set(file.path, put);
    changes.push(put);
  }

  if (expected) {
    const prior = await readDraft(ctx.projects, expected);

    if ('refusalCode' in prior) {
      return prior;
    }

    for (const path of prior.files.keys()) {
      if (!tree.has(path)) {
        changes.unshift({ remove: path });
      }
    }
  }

  const fileChange = buildMetadata(manifest, tree);

  if ('refusalCode' in fileChange) {
    return fileChange;
  }

  changes.push(fileChange);

  const edit = expected ? { expected, changes } : { name: manifest.name, changes };

  return writeDraft(ctx, edit, manifest.name);
}

async function runEdit(ctx: WidgetContext, input: Edit, expected: Snapshot) {
  const draft = await readDraft(ctx.projects, expected);

  if ('refusalCode' in draft) {
    return draft;
  }

  const changes: Change[] = [];
  let manifest = draft.manifest;

  for (const step of input.changes) {
    const allowed = pickFields(step);

    if (Object.keys(step).some((key) => !allowed.includes(key)) || allowed.length === 0) {
      return refuseWidget('INVALID_EDIT', 'Use one operation per change.');
    }

    if (step.metadata) {
      manifest = manifestSchema.parse({ ...manifest, ...step.metadata });
      continue;
    }

    const change = await readChange(ctx, step, draft.files);

    if ('refusalCode' in change) {
      return change;
    }

    changes.push(change);

    if ('put' in change) {
      draft.files.set(change.put, change);
    } else if ('move' in change) {
      const file = draft.files.get(change.move);

      if (file) {
        draft.files.delete(change.move);
        draft.files.set(change.to, file);
      }
    } else {
      draft.files.delete(change.remove);
    }
  }

  const fileChange = buildMetadata(manifest, draft.files);

  if ('refusalCode' in fileChange) {
    return fileChange;
  }

  changes.push(fileChange);

  return writeDraft(ctx, { expected, changes }, manifest.name);
}

type Step = Edit['changes'][number];

function pickFields(step: Step): string[] {
  if (step.metadata) {
    return ['metadata'];
  }

  if (step.put !== undefined) {
    return ['put', 'file', 'body', 'mediaType'];
  }

  if (step.remove !== undefined) {
    return ['remove'];
  }

  if (step.move !== undefined && step.to !== undefined) {
    return ['move', 'to'];
  }

  if (step.path !== undefined && step.find !== undefined && step.replace !== undefined) {
    return ['path', 'find', 'replace'];
  }

  return [];
}

async function readChange(
  ctx: WidgetContext,
  step: Step,
  files: Map<string, FileData>,
): Promise<
  | { put: string; mediaType: string; bytes: Uint8Array<ArrayBuffer> }
  | { move: string; to: string }
  | { remove: string }
  | WidgetRefusal
> {
  if (step.put !== undefined) {
    const put = await readFileChange(ctx, step.put, step);

    return put;
  }

  if (step.remove === manifestPath || step.move === manifestPath || step.to === manifestPath) {
    return refuseWidget('RESERVED_PATH', 'Use metadata to change widget.json.');
  }

  if (step.remove !== undefined) {
    return { remove: step.remove };
  }

  if (step.move !== undefined && step.to !== undefined) {
    return { move: step.move, to: step.to };
  }

  const file = files.get(step.path ?? '');

  if (!file || step.path === undefined || step.find === undefined || step.replace === undefined) {
    return refuseWidget('MISSING_FILE', 'Choose an existing text file.');
  }

  const text = new TextDecoder().decode(file.bytes);

  const index = text.indexOf(step.find);

  if (index === -1 || index !== text.lastIndexOf(step.find)) {
    return refuseWidget('MATCH_COUNT', 'The selected text must occur exactly once.');
  }

  const body = text.slice(0, index) + step.replace + text.slice(index + step.find.length);

  return { put: step.path, mediaType: file.mediaType, bytes: new TextEncoder().encode(body) };
}

function buildMetadata(manifest: Manifest, files: Map<string, FileData>) {
  const bytes = new TextEncoder().encode(JSON.stringify(manifest));

  const total = [...files.values()].reduce(
    (count, file) => count + file.bytes.byteLength,
    bytes.length,
  );

  if (files.size > 128 || total > 8 * 1024 * 1024 || bytes.length > 32_768) {
    return refuseWidget(
      'TOO_LARGE',
      'Use at most 128 files, 8 MiB per widget and 32 KiB of metadata.',
    );
  }

  return { put: manifestPath, bytes, mediaType: 'application/json' };
}
