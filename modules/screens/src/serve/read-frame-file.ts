import type { FrameAnswer } from '@heynixie/http-surface';
import { buildPageDocument } from '@heynixie/screen-page';
import { readBundledFile } from '../packages/read-bundled-file.ts';
import { readPackages } from '../packages/read-packages.ts';
import { pickMediaType } from '../project/pick-media-type.ts';
import { readInstanceRows } from '../state/read-instance-rows.ts';
import type { WidgetBody } from '../widgets/constants.ts';
import { DEFAULT_ENTRY } from '../widgets/read-page-source.ts';
import { readRevision } from '../widgets/read-revision.ts';
import { readFileAnswer } from './read-file-answer.ts';
import type { ServeParts, TicketTarget } from './types.ts';

type PageTarget = Extract<TicketTarget, { readonly kind: 'page' }>;

const PICTURES = 'pictures/';
const PACKAGES = 'packages/';

// One file that the page of a widget may load: the widget's own first, then a declared picture, then a
// file of a declared package.
export async function readFrameFile(
  parts: ServeParts,
  target: PageTarget,
  path: string,
  origin: string,
): Promise<FrameAnswer | null> {
  const revision = await parts.read((tx) =>
    readRevision(tx, parts.screens.versions, target.widgetID, target.revision),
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
      : readEntry(parts, target, body, { answer, origin });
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
  parts: ServeParts,
  target: PageTarget,
  body: WidgetBody,
  entry: Entry,
): Promise<FrameAnswer | null> {
  const [instance] = await parts.read((tx) =>
    readInstanceRows(tx, { instanceIDs: [target.instanceID] }),
  );

  if (instance === undefined) {
    return null;
  }

  const html = entry.answer.body;
  const depth = (body.manifest.entry ?? DEFAULT_ENTRY).split('/').length - 1;

  const pictures = body.images.map(
    (image) => [image.originalID, `${'../'.repeat(depth)}${PICTURES}${image.originalID}`] as const,
  );

  return {
    body: buildPageDocument({
      html: typeof html === 'string' ? html : new TextDecoder().decode(html),
      inputs: instance.inputs,
      pictures: Object.fromEntries(pictures),
      sources: (body.manifest.sources ?? []).map((source) => source.url),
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
  parts: ServeParts,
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

  const bytes = bundle.kind === 'read' ? readBundledFile(bundle.bytes, inner) : null;

  return bytes === null ? null : { body: bytes, mediaType: pickMediaType(inner) };
}
