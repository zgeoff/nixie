import type { PrepareContext } from '@heynixie/kernel';
import { P, match } from 'ts-pattern';
import { WIDGET_LIMITS } from '../constants.ts';
import type { ScreensScope } from '../types.ts';
import { buildKeptManifest } from '../widgets/build-kept-manifest.ts';
import { buildPageNeeds } from '../widgets/build-page-needs.ts';
import { DEFAULT_ENTRY } from '../widgets/constants.ts';
import type { PageNeeds, WidgetBody } from '../widgets/constants.ts';
import { isPageCode } from '../widgets/is-page-code.ts';
import { buildEditRefusal } from './build-edit-refusal.ts';
import { readEditedFiles } from './read-edited-files.ts';
import { readHeld } from './read-held.ts';
import { stageFiles } from './stage-files.ts';
import { stageImages } from './stage-images.ts';
import type {
  EditFile,
  EditRequest,
  ProjectChange,
  ProjectParts,
  RefusedEdit,
  StageResult,
} from './types.ts';

// Applies the changes to one revision, and stages the bytes that the widget doesn't hold yet.
export async function stageEdit(
  context: PrepareContext<ScreensScope>,
  parts: ProjectParts,
  request: EditRequest,
): Promise<StageResult> {
  const start = await readStart(context, parts, request);

  if (start.kind === 'refused') {
    return start;
  }

  const edited = await readEditedFiles(context, parts, start.body, request.changes);

  if (edited.kind === 'refused') {
    return edited;
  }

  const settings = request.changes.reduce(buildNextSettings, start.body);
  const kept = buildKeptManifest(settings.manifest);
  const problems = [...kept.problems, ...listSizeProblems(edited.files)];

  if (problems.length > 0) {
    return buildEditRefusal({ kind: 'bad-widget', problems });
  }

  const widgetID = request.widget?.widgetID ?? null;

  const written = await stageFiles(context, parts, widgetID, edited.files);

  const images = await stageImages(context, parts, {
    widgetID,
    held: start.body.images,
    wanted: kept.manifest.images ?? [],
  });

  return images.kind === 'refused'
    ? images
    : {
        kind: 'staged',
        widget: request.widget,
        body: {
          name: settings.name,
          manifest: kept.manifest,
          files: [...written.files],
          images: [...images.images],
          needs: await readNeeds(context, parts, edited.files, {
            manifest: kept.manifest,
            images: [...images.images],
          }),
        },
        added: [...written.added, ...images.added],
      };
}

const EMPTY: WidgetBody = { name: '', manifest: {}, files: [], images: [], needs: null };

async function readStart(
  context: PrepareContext<ScreensScope>,
  parts: ProjectParts,
  request: EditRequest,
): Promise<{ readonly kind: 'start'; readonly body: WidgetBody } | RefusedEdit> {
  const widget = request.widget;

  if (widget === null) {
    return { kind: 'start', body: EMPTY };
  }

  const item = { type: parts.versions.subjectType, id: widget.widgetID };

  const current = await context.read((tx) => parts.versions.read(tx, item));

  if (current.kind !== 'found') {
    return buildEditRefusal({ kind: 'missing' });
  }

  if (current.item.version !== widget.base) {
    return buildEditRefusal({ kind: 'stale', revision: current.item.version });
  }

  const from = request.from;

  // The pictures stay at hand for a manifest that declares them again, under the names that the page
  // calls them by.
  if (from === null) {
    const held = current.item.body;

    return { kind: 'start', body: { ...EMPTY, name: held.name, images: held.images } };
  }

  const start = await context.read((tx) => parts.versions.read(tx, item, from));

  return start.kind === 'found'
    ? { kind: 'start', body: start.item.body }
    : buildEditRefusal({ kind: 'missing' });
}

function buildNextSettings(body: WidgetBody, change: ProjectChange): WidgetBody {
  return match(change)
    .returnType<WidgetBody>()
    .with({ name: P.any }, (one) => ({ ...body, name: one.name }))
    .with({ manifest: P.any }, (one) => ({
      ...body,
      manifest: { ...body.manifest, ...one.manifest },
    }))
    .with({ put: P.any }, { replace: P.any }, { move: P.any }, { remove: P.any }, () => body)
    .exhaustive();
}

function listSizeProblems(files: readonly EditFile[]): readonly string[] {
  const bytes = files
    .map((file) => ('data' in file ? file.data.byteLength : file.bytes))
    .reduce((sum, size) => sum + size, 0);

  return [
    ...(files.length > WIDGET_LIMITS.files ? ['The widget has more than 128 files.'] : []),
    ...(bytes > WIDGET_LIMITS.bytes ? ['The files of the widget are larger than 8 MiB.'] : []),
  ];
}

// Kept with the revision, so a publish knows what the page lacks before anybody is asked, when nothing
// can open a file. It leaves out what a copied file names, because a forget of the original has to take
// that too.
async function readNeeds(
  context: PrepareContext<ScreensScope>,
  parts: ProjectParts,
  files: readonly EditFile[],
  body: Pick<WidgetBody, 'manifest' | 'images'>,
): Promise<PageNeeds> {
  const entry = body.manifest.entry ?? DEFAULT_ENTRY;

  const contents = new Map<string, Uint8Array>();

  const isRead = (path: string) => path === entry || isPageCode(path);

  for (const file of files.filter((one) => one.originalID === null && isRead(one.path))) {
    const data = 'data' in file ? file.data : await readHeld(context, parts, file.fileID);

    if (data !== null) {
      contents.set(file.path, data);
    }
  }

  return buildPageNeeds({ ...body, files }, contents);
}
