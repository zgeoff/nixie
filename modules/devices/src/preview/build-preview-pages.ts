import { devicePagePaths } from '@heynixie/contract';
import { buildPageFrame } from '@heynixie/wire/fetch';
import type { RenderFile } from '@heynixie/wire/render';
import { renderOrigin } from '@heynixie/wire/render';
import type { PreviewPageInput } from './types';

// the URL of an image that a page declares but the preview holds no file for, which the render
// refuses as it refuses any other file it lacks
const missingImagePath = 'images/missing';

// The file of each page region of the layout, by the region's name. A page frames as the device
// does, except that its policy sits in a meta tag, because a file carries no headers, and that its
// retained message is its first message.
export function buildPreviewPages(input: PreviewPageInput) {
  const pages = new Map<string, RenderFile>();

  const files: RenderFile[] = [];

  if (input.surface.kind !== 'layout') {
    return { pages, files };
  }

  for (const region of input.surface.layout.regions) {
    const content = region.shown?.content;

    if (content?.kind !== 'html') {
      continue;
    }

    const retained = input.retained?.get(region.name);

    const packageBases = (content.packages ?? []).flatMap((spec) =>
      input.packages?.has(spec) === true ? [`${renderOrigin}packages/${spec}/`] : [],
    );

    const widget = content.widget;
    const base = `pages/${String(pages.size)}`;

    for (const file of widget?.files ?? []) {
      files.push(toPreviewFile(file, base));
    }

    const frame = buildPageFrame({
      ...(widget === undefined
        ? {}
        : { inputs: widget.inputs, widgetBase: `${renderOrigin}${base}/` }),

      // the page names a package file by the path the device serves it at, and the render serves
      // it under its own origin
      html: toPreviewPaths(content.html),
      images: new Map(
        (content.images ?? []).map((image) => [
          image,
          `${renderOrigin}${input.images.get(image)?.path ?? missingImagePath}`,
        ]),
      ),
      imageBase: `${renderOrigin}images/`,
      initialMessages: retained === undefined ? [] : [retained],
      isPolicyInline: true,
      packageBases,
      fetches: {
        declared: (content.fetches ?? []).map((fetch) => fetch.url),
        replies: input.fetchReplies?.get(region.name) ?? {},
      },
    });

    pages.set(region.name, {
      path: widget === undefined ? `${base}.html` : `${base}/${widget.entry}`,
      mediaType: 'text/html',
      base64: Buffer.from(frame.document).toString('base64'),
    });
  }

  return { pages, files };
}

function toPreviewFile(file: RenderFile, base: string): RenderFile {
  const path = `${base}/${file.path}`;

  if (!/\.(?:m?js|cjs|css)$/iu.test(file.path)) {
    return { ...file, path };
  }

  const source = Buffer.from(file.base64, 'base64').toString();
  const base64 = Buffer.from(toPreviewPaths(source)).toString('base64');

  return { ...file, path, base64 };
}

function toPreviewPaths(text: string): string {
  return text.replaceAll(devicePagePaths.packages, `${renderOrigin}packages/`);
}
