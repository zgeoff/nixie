import type { V1Source } from '@heynixie/v1-import/extension';
import { z } from 'zod';
import { V1_MANIFEST_PATH } from '../constants.ts';
import type {
  OpenedFile,
  OpenedInstance,
  OpenedRevision,
  OpenedWidget,
  V1Revision,
  V1ScreensSource,
  V1Widget,
} from '../types.ts';

// v1 sealed every part of a widget under the widget's own key, bound to the part's ID and to one of
// these numbers for its kind.
const PARTS = { manifest: 0, file: 1, value: 2 } as const;

type OpenSealed = V1Source['openSealed'];

// Opens each widget's revisions, files and instances. A part that doesn't open comes back as null, and
// so does a revision that lacks one of its files.
export async function readOpenedWidgets(
  source: Pick<V1ScreensSource, 'widgets' | 'readBlob'>,
  openSealed: OpenSealed,
): Promise<OpenedWidget[]> {
  const widgets: OpenedWidget[] = [];

  for (const widget of source.widgets) {
    const contents = new Map<string, Uint8Array>();

    const revisions: OpenedRevision[] = [];
    const instances: OpenedInstance[] = [];

    for (const revision of widget.revisions) {
      const opened = await readRevision(source.readBlob, openSealed, {
        widget,
        revision,
        contents,
      });

      revisions.push(opened);
    }

    for (const instance of widget.instances) {
      const state = await openSealed(
        widget.keyID,
        instance.state,
        `${instance.instanceID}#${String(PARTS.value)}`,
      );

      instances.push({
        instanceID: instance.instanceID,
        isRetired: instance.isRetired,
        state: state.kind === 'open' ? parseText(state.bytes) : null,
      });
    }

    widgets.push({
      widgetID: widget.widgetID,
      publishedRevision: widget.publishedRevision,
      isRetired: widget.isRetired,
      revisions,
      instances,
      contents,
    });
  }

  return widgets;
}

const projectFile = z.object({ path: z.string(), mediaType: z.string(), blob: z.string() });
const projectManifest = z.object({ files: z.array(projectFile) });

interface RevisionRead {
  readonly widget: V1Widget;
  readonly revision: V1Revision;

  // the bytes opened so far, by blob, which each revision adds to
  readonly contents: Map<string, Uint8Array>;
}

async function readRevision(
  readBlob: V1ScreensSource['readBlob'],
  openSealed: OpenSealed,
  read: RevisionRead,
): Promise<OpenedRevision> {
  const revision = read.revision.revision;
  const atMs = read.revision.atMs;
  const lost: OpenedRevision = { revision, atMs, body: null };
  const keyID = read.widget.keyID;

  const sealed = await openSealed(
    keyID,
    read.revision.manifest,
    `${revision}#${String(PARTS.manifest)}`,
  );

  const text = sealed.kind === 'open' ? parseText(sealed.bytes) : null;
  const listed = projectManifest.safeParse(text);

  if (!listed.success) {
    return lost;
  }

  const files: OpenedFile[] = [];
  let manifest: unknown = null;
  let manifestBlobID = '';

  for (const file of listed.data.files) {
    let content = read.contents.get(file.blob) ?? null;

    content ??= await readContent(readBlob, openSealed, keyID, file.blob);

    if (content === null) {
      return lost;
    }

    read.contents.set(file.blob, content);

    if (file.path === V1_MANIFEST_PATH) {
      manifest = parseText(content);
      manifestBlobID = file.blob;
    } else {
      files.push({ path: file.path, mediaType: file.mediaType, blobID: file.blob });
    }
  }

  return manifest === null ? lost : { revision, atMs, body: { manifest, manifestBlobID, files } };
}

function parseText(bytes: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}

async function readContent(
  readBlob: V1ScreensSource['readBlob'],
  openSealed: OpenSealed,
  keyID: string,
  blobID: string,
): Promise<Uint8Array | null> {
  const blob = readBlob(blobID);

  if (blob === null) {
    return null;
  }

  const opened = await openSealed(keyID, blob, `${blobID}#${String(PARTS.file)}`);

  return opened.kind === 'open' ? opened.bytes : null;
}
