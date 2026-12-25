import { FILE_SUBJECT_TYPE } from '@heynixie/files';
import type { FrameAnswer } from '@heynixie/http-surface';
import { buildPageDocument, parsePackageBundle } from '@heynixie/screen-page';
import { readPackages } from '../packages/read-packages.ts';
import { pickMediaType } from '../project/pick-media-type.ts';
import type { ScreensParts } from '../types.ts';
import { PICTURES } from '../widgets/constants.ts';
import type { WidgetBody } from '../widgets/constants.ts';
import { DEFAULT_ENTRY } from '../widgets/read-page-source.ts';
import { readRevision } from '../widgets/read-revision.ts';
import { buildPicturePaths } from './build-picture-paths.ts';
import { readFileAnswer } from './read-file-answer.ts';
import type { ReadScreens } from './types.ts';

export interface FrameFileParts {
  readonly screens: Pick<ScreensParts, 'files' | 'options' | 'versions'>;
  readonly read: ReadScreens;
}

// The page of one revision of a widget, with the inputs of whoever shows it.
export interface PageSource {
  readonly widgetID: string;
  readonly revision: number;

  // Null once they are gone.
  readonly readInputs: () => Promise<Readonly<Record<string, unknown>> | null>;
}

export const PACKAGES = 'packages/';

// One file that the page of a widget may load: the widget's own first, then a declared picture, then a
// file of a declared package.
export async function readFrameFile(
  parts: FrameFileParts,
  source: PageSource,
  path: string,
  origin: string,
): Promise<FrameAnswer | null> {
  const revision = await parts.read((tx) =>
    readRevision(tx, parts.screens.versions, source.widgetID, source.revision),
  );

  if (revision === null) {
    return null;
  }

  const body = revision.body;
  const file = body.files.find((one) => one.path === path);

  if (file !== undefined) {
    const answer = await readFileAnswer(parts, file.fileID, file.mediaType);

    return answer === null || path !== (body.manifest.entry ?? DEFAULT_ENTRY)
      ? answer
      : readEntry(parts, source, body, { answer, origin });
  }

  if (path.startsWith(PICTURES)) {
    const picture = body.images.find((image) => image.originalID === path.slice(PICTURES.length));

    return picture === undefined ? null : readFileAnswer(parts, picture.fileID);
  }

  return path.startsWith(PACKAGES)
    ? readPackageAnswer(parts, body, path.slice(PACKAGES.length))
    : null;
}

interface Entry {
  readonly answer: FrameAnswer;
  readonly origin: string;
}

async function readEntry(
  parts: FrameFileParts,
  source: PageSource,
  body: WidgetBody,
  entry: Entry,
): Promise<FrameAnswer | null> {
  const inputs = await source.readInputs();

  if (inputs === null) {
    return null;
  }

  const readShortID = parts.screens.options.readShortID;

  const images = await parts.read((tx) =>
    Promise.all(
      body.images.map(async (image) => {
        const subject = { type: FILE_SUBJECT_TYPE, id: image.originalID };

        return { ...image, shortID: await readShortID(tx.wired, subject) };
      }),
    ),
  );

  const html = entry.answer.body;

  return {
    body: buildPageDocument({
      html: typeof html === 'string' ? html : new TextDecoder().decode(html),
      inputs,
      pictures: buildPicturePaths(images, body.manifest.entry ?? DEFAULT_ENTRY),
      sources: (body.manifest.sources ?? []).map((declared) => declared.url),
    }),
    mediaType: 'text/html; charset=utf-8',

    // Only nixie itself, and no address to connect to. A package keeps icons and fonts in its styles.
    policy: {
      scripts: [entry.origin],
      styles: [entry.origin],
      images: [entry.origin, 'data:'],
      fonts: [entry.origin, 'data:'],
    },
  };
}

async function readPackageAnswer(
  parts: FrameFileParts,
  body: WidgetBody,
  path: string,
): Promise<FrameAnswer | null> {
  const spec = (body.manifest.packages ?? []).find((one) => path.startsWith(`${one}/`));

  if (spec === undefined) {
    return null;
  }

  const inner = path.slice(spec.length + 1);

  const packages = await parts.read((tx) => readPackages(tx, [spec]));

  const held = packages.get(spec);

  if (held === undefined || !held.paths.has(inner)) {
    return null;
  }

  const bundle = await parts.screens.files.readOwn({ read: parts.read }, held.fileID);

  const files = bundle.kind === 'read' ? parsePackageBundle(bundle.bytes) : null;
  const file = files?.find((one) => one.path === inner);

  return file === undefined ? null : { body: file.bytes, mediaType: pickMediaType(inner) };
}
