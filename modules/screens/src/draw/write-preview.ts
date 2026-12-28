import type { z } from 'zod';
import type { ScreensParts, ScreensWrite } from '../types.ts';
import type { previewOutput } from './constants.ts';
import type { StagedPreview } from './stage-preview.ts';

// Keeps the picture of a preview as a file, left out of the lists of files.
export async function writePreview(
  tx: ScreensWrite,
  parts: Pick<ScreensParts, 'files'>,
  preview: StagedPreview,
): Promise<z.input<typeof previewOutput>> {
  const saved =
    preview.staged === null
      ? null
      : await parts.files.save(tx.wired, preview.staged, {
          madeWith: preview.madeWith,
          isListed: false,
        });

  return {
    picture: saved?.id ?? null,
    reason: preview.reason,
    width: preview.size?.width ?? null,
    height: preview.size?.height ?? null,
    pixelRatio: preview.size?.pixelRatio ?? null,
    errors: [...preview.errors],
  };
}
