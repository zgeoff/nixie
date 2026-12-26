import type { StagedFile } from '@heynixie/files';
import type { PrepareContext, SubjectRef } from '@heynixie/kernel';
import type { PictureLibrary, ScreensParts, ScreensScope, StagedLibraryPicture } from '../types.ts';
import { collectPreviewErrors } from './collect-preview-errors.ts';
import type { DrawnError } from './constants.ts';
import { drawScene } from './draw-scene.ts';
import type { DrawSize, SceneToDraw } from './types.ts';

export interface StagedPreview {
  readonly staged: StagedFile | null;

  // The picture for the images library, in place of a file of its own.
  readonly saved: StagedLibraryPicture | null;
  readonly reason: string | null;
  readonly size: Pick<DrawSize, 'width' | 'height' | 'pixelRatio'> | null;
  readonly errors: readonly DrawnError[];

  // what the picture shows, so forgetting one of them takes the picture too
  readonly copies: readonly SubjectRef[];
}

interface PreviewToStage extends SceneToDraw {
  readonly name: string;
  readonly copies: readonly SubjectRef[];

  // what is known of its pages before it is drawn
  readonly errors: readonly DrawnError[];

  // The regions whose page is open on the screen, which reports its own errors.
  readonly openRegions: ReadonlySet<string>;

  // the time of each error that the drawing finds
  readonly nowMs: number;

  // The images library when the picture goes there, or null for a file of its own.
  readonly library: PictureLibrary | null;
}

// Draws a preview and stages its picture, which the action then saves.
export async function stagePreview(
  context: PrepareContext<ScreensScope>,
  parts: ScreensParts,
  preview: PreviewToStage,
): Promise<StagedPreview> {
  const drawn = await drawScene(parts.drawing, parts.data, preview, context.signal);

  const known = { size: preview.size, copies: preview.copies };

  if (drawn.kind === 'none') {
    return { ...known, staged: null, saved: null, reason: drawn.reason, errors: preview.errors };
  }

  const regions = preview.scene.layout?.regions ?? [];

  const errors = collectPreviewErrors({
    known: preview.errors,
    drawn: drawn.errors.map((error) => ({
      region: regions.find((region) => region.page?.shownID === error.shownID)?.region ?? null,
      atMs: preview.nowMs,
      message: error.message,
    })),
    openRegions: preview.openRegions,
  });

  if (preview.library !== null) {
    const saved = await preview.library.stage(drawn.png, context);

    return saved.kind === 'staged'
      ? { ...known, staged: null, saved, reason: null, errors }
      : {
          ...known,
          staged: null,
          saved: null,
          reason: `The images library can't take the picture, because ${saved.reason}.`,
          errors,
        };
  }

  const staged = await parts.files.stage(
    { name: `${preview.name}.png`, mediaType: 'image/png', bytes: drawn.png },
    context,
  );

  return { ...known, staged, saved: null, reason: null, errors };
}
