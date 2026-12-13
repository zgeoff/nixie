import { parseJSONObject } from '@heynixie/log/records';
import type { RenderFile } from '@heynixie/wire/render';
import invariant from 'tiny-invariant';
import { readPreviewPage } from './read-preview-page';

export function readPreviewData(files: readonly RenderFile[]) {
  const page = readPreviewPage(files);

  const data = /<script type="application\/json" id="preview-data">(?<data>[^<]+)<\/script>/u.exec(
    page,
  )?.groups?.['data'];

  invariant(data !== undefined, 'the preview has a data block');

  return parseJSONObject(data);
}
