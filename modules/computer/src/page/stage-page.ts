import { SCREEN_WIDTH } from '@heynixie/computer-wire';
import type { GuestPage } from '@heynixie/computer-wire';
import { fitPicture } from '@heynixie/files';
import type { FileAsker, Files, StagedFile } from '@heynixie/files';
import type { StagedPage } from './types.ts';

// Stores the page's words and its picture, outside any transaction.
export async function stagePage(
  files: Pick<Files, 'stage'>,
  asker: FileAsker & { readonly signal: AbortSignal },
  read: GuestPage,
): Promise<StagedPage> {
  const { picture, text, ...page } = read;

  const words = await files.stage(
    { name: 'page.txt', mediaType: 'text/plain', bytes: new TextEncoder().encode(text) },
    asker,
  );

  asker.signal.throwIfAborted();

  return {
    page,
    text,
    files: {
      text: words,
      picture: picture === null ? null : await stagePicture(files, asker, picture.base64),
    },
  };
}

const MAX_PICTURE_BYTES = 2 * 1024 * 1024;

// Null for a picture that doesn't decode, because the page's words still count.
export async function stagePicture(
  files: Pick<Files, 'stage'>,
  asker: FileAsker & { readonly signal: AbortSignal },
  base64: string,
): Promise<StagedFile | null> {
  const fitted = await fitPicture(Uint8Array.fromBase64(base64), {
    longEdge: SCREEN_WIDTH,
    maxBytes: MAX_PICTURE_BYTES,
  });

  asker.signal.throwIfAborted();

  return fitted.kind === 'picture'
    ? files.stage({ name: 'screen', mediaType: fitted.mediaType, bytes: fitted.bytes }, asker)
    : null;
}
