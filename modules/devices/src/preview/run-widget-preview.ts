import type { RegionContent } from '@heynixie/contract';
import { imageLimits } from '@heynixie/contract';
import type { DeviceToolOptions } from '../tool/device-tool-options';
import type { LayoutView } from '../types';
import { buildPreviewPage } from './build-preview-page';
import { readPreviewImages } from './read-preview-images';
import { readPreviewPackages } from './read-preview-packages';
import type { DevicePreview } from './run-device-preview';

interface PreviewSize {
  readonly width: number;
  readonly height: number;
  readonly theme: 'dark' | 'light';
}

interface WidgetPreview {
  readonly picture: DevicePreview['picture'];
  readonly errors: string[];
}

export async function runWidgetPreview(
  options: DeviceToolOptions,
  content: Extract<RegionContent, { kind: 'html' }>,
  size: PreviewSize,
): Promise<WidgetPreview> {
  const preview = options.preview;

  if (preview === undefined) {
    return { picture: null, errors: ['Preview is unavailable.'] };
  }

  const images = await readPreviewImages(options.log, content.images ?? []);
  const packages = await readPreviewPackages(options.log, content.packages ?? []);

  const layout: LayoutView = {
    layoutID: 'preview',
    columns: ['1fr'],
    rows: ['1fr'],
    regions: [
      {
        name: 'widget',
        column: 1,
        row: 1,
        columnSpan: 1,
        rowSpan: 1,
        background: null,
        shown: { shownID: 'preview', sequence: 0, untilMs: null, content },
      },
    ],
  };

  const outcome = await preview.draw({
    width: size.width,
    height: size.height,
    pixelRatio: 1,
    files: buildPreviewPage({
      assets: preview.assets,
      surface: { kind: 'layout', layout },
      images: images.files,
      packages,
      nowMs: options.clock.now(),
      timeZone: preview.timeZone,
      theme: size.theme,
    }),
  });

  if (outcome.kind === 'failed') {
    return { picture: null, errors: [outcome.reason] };
  }

  const errors = [
    ...(outcome.errors ?? []),
    ...outcome.refused.map((url) => `Missing preview file: ${url}`),
  ];

  if (outcome.png.byteLength > imageLimits.bytes) {
    return { picture: null, errors: [...errors, 'The preview exceeds the image limit.'] };
  }

  return {
    picture: {
      mediaType: 'image/png',
      bytes: outcome.png,
      sources: images.sources,
      hasPhoto: images.hasPhoto,
      imageUUIDs: images.uuids,
    },
    errors,
  };
}
