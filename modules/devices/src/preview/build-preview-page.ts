import type { RenderFile } from '@heynixie/wire/render';
import { renderEntryPath } from '@heynixie/wire/render';
import { toLayoutState } from '../layout/to-layout-state';
import { buildPreviewPages } from './build-preview-pages';
import type { PreviewPageInput } from './types';

// The browser renders the same layout the live device receives. Local frame paths replace
// the tickets that only a connected device can use.
export function buildPreviewPage(input: PreviewPageInput): RenderFile[] {
  const built = buildPreviewPages(input);
  const pages = built.pages;

  const frames = new Map(
    [...pages].map(
      ([region, file]) =>
        [
          region,
          {
            frame: file.path
              .split('/')
              .map((segment) => encodeURIComponent(segment))
              .join('/'),
            images: [],
          },
        ] as const,
    ),
  );

  const surface =
    input.surface.kind === 'blocks' ? input.surface : toLayoutState(input.surface.layout, frames);

  const images = Object.fromEntries([...input.images].map(([image, file]) => [image, file.path]));

  // JSON in a script element must not let markup in a note end the element.
  const data = JSON.stringify({
    surface,
    images,
    nowMs: input.nowMs,
    timeZone: input.timeZone,
    theme: input.theme,
  }).replaceAll('<', String.raw`\u003c`);

  const html =
    '<!doctype html><html><head><meta charset="utf-8">' +
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; ' +
    "script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; frame-src 'self'\">" +
    '<link rel="stylesheet" href="screen.css">' +
    '<style>html,body,#root{margin:0;width:100%;height:100%;overflow:hidden;background:black}</style>' +
    '</head><body><div id="root"></div>' +
    `<script type="application/json" id="preview-data">${data}</script>` +
    '<script src="screen.js"></script></body></html>';

  return [
    {
      path: renderEntryPath,
      mediaType: 'text/html',
      base64: Buffer.from(html).toString('base64'),
    },
    ...input.images.values(),
    ...pages.values(),
    ...built.files,
    ...[...(input.packages?.values() ?? [])].flat(),
    ...input.assets,
  ];
}
